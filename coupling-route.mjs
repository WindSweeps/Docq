import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {compatibleCouplingPolicy, runCoupling, validCouplingObservation, validCouplingSetup} from './dist/coupling-model.js';

const jobs = new Map();
let activeJob;
let driverModule;

class RouteError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function configuredDriver() {
  const filename = process.env.DOCQ_COUPLING_DRIVER;
  if (!filename) throw new RouteError(503, '本地服务尚未配置电机和功率计驱动');
  driverModule ??= import(pathToFileURL(path.resolve(filename)).href);
  const {default: driver} = await driverModule;
  if (!validCouplingSetup(driver?.setup) ||
      ['sample', 'moveAxis', 'stop'].some(method => typeof driver[method] !== 'function')) {
    throw new RouteError(503, '电机驱动缺少轴限位、参考光功率或设备操作接口');
  }
  return driver;
}

function respond(res, status, body) {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(body));
}

async function readRequest(req) {
  const port = req.socket.localPort === 80 ? '' : ':' + req.socket.localPort;
  const allowed = ['127.0.0.1' + port, 'localhost' + port];
  if (!allowed.includes(req.headers.host) || req.headers.origin !== 'http://' + req.headers.host) {
    throw new RouteError(403, '请从 Docq 本地页面操作设备');
  }
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
    throw new RouteError(405, '请提交 JSON 请求');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 128 * 1024) throw new RouteError(413, '模型或请求过大');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new RouteError(400, 'JSON 请求无效'); }
}

function interrupt(job, fault = '') {
  if (job.stopTask) return job.stopTask;
  clearTimeout(job.lease);
  job.fault = fault;
  job.phase = 'stopping';
  job.controller.abort();
  job.stopTask = Promise.resolve().then(() => job.driver.stop()).then(
    () => '',
    error => '设备停止失败：' + error.message
  );
  return job.stopTask;
}

function refreshLease(job) {
  clearTimeout(job.lease);
  job.lease = setTimeout(() => interrupt(job, '浏览器连接已断开，实机运行已停止'), 15000);
  job.lease.unref();
}

function hardwareEnvironment(job) {
  const {driver, controller} = job;
  const {setup} = driver;
  const signal = controller.signal;
  async function deviceOperation(operation) {
    signal.throwIfAborted();
    const timer = setTimeout(() => interrupt(job, '设备操作超时'), 20000);
    try {
      const result = await operation();
      signal.throwIfAborted();
      return result;
    } finally {
      clearTimeout(timer);
    }
  }
  async function sample() {
    const observation = await deviceOperation(() => driver.sample({signal}));
    if (!validCouplingObservation(setup, observation)) throw new Error('设备位置越界或功率读数无效');
    return observation;
  }
  return {
    setup,
    sample,
    async move(axis, target) {
      const previous = await sample();
      const {id, min, max, step} = setup.axes[axis];
      const tolerance = step * 0.05;
      if (!Number.isFinite(target) || target < min || target > max ||
          Math.abs(target - previous.position[axis]) > step + tolerance) {
        throw new Error('目标位置超出轴限位或当前读回允许的单步距离');
      }
      await deviceOperation(() => driver.moveAxis({axis: id, target, signal}));
      const current = await sample();
      if (Math.abs(current.position[axis] - target) > tolerance) {
        throw new Error('电机读回位置未到达目标');
      }
      return current;
    }
  };
}

async function execute(job, settings) {
  try {
    job.result = await runCoupling(hardwareEnvironment(job), {
      ...settings,
      signal: job.controller.signal,
      onProgress: progress => { job.progress = progress; }
    });
    job.controller.signal.throwIfAborted();
    job.phase = 'complete';
  } catch (error) {
    const cancelled = job.controller.signal.aborted;
    const stopError = await interrupt(job);
    job.error = [job.fault || (!cancelled ? error.message : ''), stopError].filter(Boolean).join('。');
    job.phase = job.error ? 'error' : 'stopped';
  } finally {
    clearTimeout(job.lease);
    activeJob = null;
    setTimeout(() => jobs.delete(job.id), 5 * 60 * 1000).unref();
  }
}

export async function couplingRoute(req, res) {
  try {
    const request = await readRequest(req);
    if (request?.action === 'describe') {
      respond(res, 200, {setup: (await configuredDriver()).setup});
      return;
    }
    if (request?.action === 'start') {
      const driver = await configuredDriver();
      if (activeJob) throw new RouteError(409, '另一个实机任务正在运行');
      const {mode, steps, policy} = request;
      if (!['train', 'apply'].includes(mode) || !Number.isInteger(steps) ||
          steps < 1 || steps > (mode === 'train' ? 4096 : 120) ||
          (mode === 'apply' && !compatibleCouplingPolicy(policy, driver.setup))) {
        throw new RouteError(400, '任务步数或模型不适用于当前装置');
      }
      const job = {id: randomUUID(), driver, controller: new AbortController(), phase: 'running'};
      activeJob = job;
      jobs.set(job.id, job);
      refreshLease(job);
      void execute(job, {steps, policy: mode === 'apply' ? policy : undefined});
      respond(res, 202, {id: job.id});
      return;
    }
    const job = jobs.get(request?.id);
    if (!job) throw new RouteError(404, '找不到实机任务');
    if (request.action === 'stop' && job.phase === 'running') void interrupt(job);
    if (request.action === 'status' && job.phase === 'running') refreshLease(job);
    if (!['stop', 'status'].includes(request.action)) throw new RouteError(400, '未知实机操作');
    respond(res, 200, {phase: job.phase, progress: job.progress, result: job.result, error: job.error || job.fault});
  } catch (error) {
    respond(res, error.status ?? 500, {error: error.message});
  }
}
