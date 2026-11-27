import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const executable = process.env.FLIR_CAMERA_EXECUTABLE || path.join(homedir(),
  'Documents','ChatGPT','Optical Design','flir_camera_harness_v2.0.1','runtime','FLIR_ROI_Camera.exe');
const allowed = new Set(('status list_cameras open_camera close_camera start_capture stop_capture parameters set_exposure set_gain set_auto_brightness set_trigger set_roi clear_curve clear_peak get_curve preview export_curve record_start record_stop record_status record_export record_recover job_status photo_configure photo_status context_get context_set monitor_addresses monitor_start monitor_stop show_window view_cameras view_snapshot view_close camera_profile').split(' ').map(name => 'flir_'+name));
let session;

function connect() {
  const args = ['--mcp'];
  if (process.env.FLIR_CAMERA_REPLAY === '1') {
    args.push('--standalone','--replay');
    if (process.env.FLIR_CAMERA_REPLAY_IMAGE) args.push(process.env.FLIR_CAMERA_REPLAY_IMAGE);
    args.push('--output-dir',fileURLToPath(new URL('./artifacts/flir-replay',import.meta.url)));
  }
  else args.push('--attach');
  const child = spawn(executable,args,{stdio:['pipe','pipe','ignore'],windowsHide:true});
  const pending = new Map();
  let id = 0;
  const fail = error => {
    session = undefined;
    for (const {reject} of pending.values()) reject(error);
    pending.clear();
  };
  child.on('error',fail);
  child.on('exit',() => fail(new Error('FLIR 进程已退出')));
  child.stdin.on('error',fail);
  createInterface({input:child.stdout}).on('line',line => {
    let reply;
    try { reply = JSON.parse(line); } catch { return; }
    const request = pending.get(reply.id);
    if (!request) return;
    pending.delete(reply.id);
    if (reply.error) request.reject(new Error(reply.error.message));
    else request.resolve(reply.result);
  });
  const send = (method,params,id) => child.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params,id})+'\n');
  const call = (method,params) => new Promise((resolve,reject) => {
    const token = ++id;
    const timer = setTimeout(() => {pending.delete(token);reject(new Error('FLIR 调用超时'));},30000);
    pending.set(token,{resolve:value => {clearTimeout(timer);resolve(value);},reject:error => {clearTimeout(timer);reject(error);}});
    send(method,params,token);
  });
  const ready = call('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'Docq FLIR',version:'1.0'}})
    .then(() => {send('notifications/initialized',{});return call('tools/list',{});});
  return {call,ready};
}

export async function flirRoute(req,res) {
  const finish = (status,data) => {
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(data));
  };
  const port = req.socket.localPort;
  if (req.method !== 'POST' || !['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host) ||
      req.headers.origin !== 'http://'+req.headers.host || !req.headers['content-type']?.startsWith('application/json')) {
    finish(403,{error:'请从本地工作区连接相机'});return;
  }
  try {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 32768) {finish(413,{error:'请求超出大小限制'});return;}
    }
    const {name,arguments:parameters} = JSON.parse(body);
    if (name !== 'tools/list' && !allowed.has(name)) {finish(400,{error:'未知相机操作'});return;}
    if (!session) session = connect();
    const connection = session;
    const list = await connection.ready;
    const tools = list.tools.filter(tool => allowed.has(tool.name));
    if (name === 'tools/list') finish(200,{tools,replay:process.env.FLIR_CAMERA_REPLAY === '1'});
    else if (!tools.some(tool => tool.name === name)) finish(400,{error:'当前运行时未提供该操作'});
    else finish(200,await connection.call('tools/call',{name,arguments:parameters || {}}));
  } catch (error) {
    finish(503,{error:error.code === 'ENOENT' ? '未找到 FLIR 相机运行时' : error.message});
  }
}
