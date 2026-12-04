import {compatibleCouplingPolicy, fiberDemo, runCoupling, simulateCoupling} from './coupling-model.js';
import {inStudioWorkspace, mountDockChild} from './dock-child.js';
import {featurePublisher, hubRead, hubWrite, profileKey, stillPlot} from './hub-store.js';

{
  const find = name => document.getElementById('coupling-' + name);
  const source = find('source');
  const trainForm = find('train');
  const applyForm = find('apply');
  const modelSelect = applyForm.elements.namedItem('model');
  const trainSteps = trainForm.elements.namedItem('steps');
  const stopButton = find('stop');
  const positionInputs = [find('x'), find('y')];
  const localService = location.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(location.hostname);
  const publish = featurePublisher('coupling');
  const modelsKey = profileKey() + 'coupling.models';
  const resultKey = profileKey() + 'coupling.result';
  const operationLabel = {train: '新建学习', apply: '应用模型'};
  const defaultTraining = {simulation: 2400, hardware: 96};
  const modelDate = new Intl.DateTimeFormat('zh-CN', {month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'});
  let setup = fiberDemo;
  let lastSource = source.value;
  let configurationRequest = 0;
  let job;

  for (const [axis, input] of positionInputs.entries()) input.value = fiberDemo.start[axis];

  function number(value) {
    if (value && (Math.abs(value) < 0.001 || Math.abs(value) >= 1e6)) return value.toExponential(3);
    return String(Number(value.toFixed(4)));
  }

  const power = value => number(value) + ' mW';
  const axisValue = (value, axis) => number(value) + ' ' + axis.unit;

  function status(message, state = '') {
    find('status').textContent = message;
    find('status').dataset.state = state;
  }

  function models() {
    const saved = hubRead(modelsKey, []);
    return Array.isArray(saved) ? saved : [];
  }

  function modelOptions(preferred = modelSelect.value) {
    const compatible = setup ? models().filter(item => compatibleCouplingPolicy(item?.policy, setup)) : [];
    modelSelect.replaceChildren();
    if (!compatible.length) modelSelect.add(new Option('没有适用的已训练模型', ''));
    for (const item of compatible.reverse()) {
      const description = [item.name, item.sourceLabel];
      if (Number.isFinite(item.createdAt)) description.push(modelDate.format(item.createdAt));
      modelSelect.add(new Option(description.join(' · '), item.id));
    }
    if (compatible.some(item => item.id === preferred)) modelSelect.value = preferred;
    refreshButtons();
  }

  function refreshButtons() {
    source.disabled = Boolean(job);
    find('reconnect').disabled = Boolean(job);
    for (const input of document.querySelectorAll('#coupling-controls input, #coupling-apply select')) {
      input.disabled = Boolean(job);
    }
    const ready = Boolean(setup && !job);
    trainForm.querySelector('button').disabled = !ready;
    applyForm.querySelector('button').disabled = !ready || !modelSelect.value;
    stopButton.hidden = !job;
    stopButton.disabled = Boolean(job?.controller.signal.aborted);
  }

  async function hardwareRequest(action, properties = {}, keepalive = false) {
    const response = await fetch('/api/coupling', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({action, ...properties}),
      keepalive,
      signal: AbortSignal.timeout(5000)
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('本地 Docq 服务未加载强化学习接口');
    }
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    return body;
  }

  async function switchSource() {
    const request = ++configurationRequest;
    const hardware = source.value === 'hardware';
    if (Number(trainSteps.value) === defaultTraining[lastSource]) trainSteps.value = defaultTraining[source.value];
    lastSource = source.value;
    find('simulation').hidden = hardware;
    find('hardware').hidden = !hardware;
    find('local-link').hidden = localService;
    find('reconnect').hidden = !localService;
    setup = hardware ? null : fiberDemo;
    modelOptions();
    if (!hardware) return;
    const connection = find('connection');
    if (!localService) {
      connection.textContent = '实机由连接电机和功率计的电脑上的 Docq 本地服务驱动。';
      return;
    }
    connection.textContent = '正在读取设备配置…';
    try {
      const response = await hardwareRequest('describe');
      if (request !== configurationRequest) return;
      setup = response.setup;
      const limits = setup.axes.map(axis => axis.label + ' ' + axisValue(axis.min, axis) + ' 至 ' +
        axisValue(axis.max, axis) + '，单步 ' + axisValue(axis.step, axis));
      connection.textContent = [setup.label, ...limits, '参考光功率 ' + power(setup.referenceMw)].join(' · ');
      modelOptions();
    } catch (error) {
      if (request === configurationRequest) connection.textContent = error.message;
    }
  }

  function drawTrace(trace) {
    find('figure').hidden = !trace.length;
    if (!trace.length) return;
    const canvas = find('trace');
    const ctx = canvas.getContext('2d');
    const left = 84, top = 18, width = canvas.width - 104, height = canvas.height - 54;
    const peak = Math.max(...trace) || 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '16px system-ui';
    ctx.fillStyle = '#b8cac3';
    ctx.strokeStyle = '#334247';
    for (const fraction of [0, 0.5, 1]) {
      const y = top + height * (1 - fraction);
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + width, y);
      ctx.stroke();
      ctx.fillText(number(peak * fraction), 8, y + 5);
    }
    ctx.fillText('0', left, canvas.height - 11);
    ctx.textAlign = 'right';
    ctx.fillText(String(trace.length - 1) + ' 步', left + width, canvas.height - 11);
    ctx.textAlign = 'left';
    ctx.strokeStyle = '#9ce5bd';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [index, point] of trace.entries()) {
      const x = left + index * width / Math.max(1, trace.length - 1);
      const y = top + height * (1 - point / peak);
      if (index) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  function reportProgress({usedSteps, current, best, trace}) {
    find('progress').value = usedSteps;
    find('running').hidden = false;
    find('running').textContent = usedSteps + ' / ' + job.steps + ' 步 · 当前 ' +
      power(current.powerMw) + ' · 最佳 ' + power(best.powerMw);
    drawTrace(trace);
  }

  function completedResult(result) {
    const {before, after, best, trace, reward, axes, name, mode, label, usedSteps} = result;
    const rows = axes.map((axis, index) => [axis.label, axisValue(before.position[index], axis),
      axisValue(after.position[index], axis)]);
    find('summary').hidden = false;
    find('before-power').textContent = power(before.powerMw);
    find('after-power').textContent = power(after.powerMw);
    find('reward').textContent = (reward > 0 ? '+' : '') + number(reward);
    status(mode === 'train' ? '训练完成，模型已保存' : '应用完成', 'complete');
    find('outcome').textContent = [name, label, usedSteps + ' 步', '最佳读数 ' + power(best.powerMw)].join(' · ');
    find('positions').replaceChildren(...rows.map(values => {
      const row = document.createElement('tr');
      for (const [index, value] of values.entries()) {
        const cell = document.createElement(index === 0 ? 'th' : 'td');
        if (!index) cell.scope = 'row';
        cell.textContent = value;
        row.append(cell);
      }
      return row;
    }));
    drawTrace(trace);
    return rows;
  }

  function storeResult(result, task, mode, name, runSetup) {
    const {policy, ...measurements} = result;
    if (mode === 'train') {
      const record = {id: crypto.randomUUID(), name, createdAt: Date.now(), sourceLabel: runSetup.label, policy};
      hubWrite(modelsKey, [...models(), record]);
      modelOptions(record.id);
    }
    if (mode === 'apply' && !task.hardware) {
      for (const [axis, input] of positionInputs.entries()) input.value = result.after.position[axis];
    }
    const summary = {...measurements, name, mode, axes: runSetup.axes, label: runSetup.label};
    hubWrite(resultKey, summary);
    const rows = completedResult(summary);
    publish({
      title: operationLabel[mode] + ' · ' + name,
      stats: [runSetup.label, power(summary.before.powerMw) + ' → ' + power(summary.after.powerMw),
        '调参奖励 ' + find('reward').textContent],
      rows: rows.map(([axis, before, after]) => [axis, before + ' → ' + after]),
      plots: [{name: '动作后的光功率（mW）', src: stillPlot('#coupling-trace')}]
    });
  }

  function requestStop(task) {
    if (task.hardware && task.id) {
      task.stopRequest ??= hardwareRequest('stop', {id: task.id}, true).catch(error => {
        status('停止请求未送达，实机服务正在等待连接超时。' + error.message, 'error');
        throw error;
      });
      return task.stopRequest;
    }
  }

  async function runHardware(task, mode, policy) {
    task.id = (await hardwareRequest('start', {mode, steps: task.steps, policy})).id;
    for (;;) {
      if (task.controller.signal.aborted) await requestStop(task);
      const update = await hardwareRequest('status', {id: task.id});
      if (update.progress) reportProgress(update.progress);
      if (update.phase === 'complete') return update.result;
      if (update.phase === 'stopped') throw new DOMException('已停止', 'AbortError');
      if (update.phase === 'error') throw new Error(update.error);
      if (update.phase === 'stopping') status(update.error || '正在停止…');
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }

  async function start(mode, form) {
    if (job || !setup) return;
    const fields = new FormData(form);
    const steps = Number(fields.get('steps'));
    const hardware = source.value === 'hardware';
    const saved = mode === 'apply' ? models().find(item => item?.id === fields.get('model')) : undefined;
    const name = mode === 'train' ? fields.get('name').trim() : saved?.name;
    if (!name) {
      status(mode === 'train' ? '请输入模型名称' : '请选择已训练模型', 'error');
      return;
    }
    if (mode === 'apply' && !compatibleCouplingPolicy(saved?.policy, setup)) {
      status('请选择适用于当前装置的模型', 'error');
      return;
    }
    if (!hardware && !positionInputs.every(input => input.reportValidity())) return;
    const startPosition = positionInputs.map(input => input.valueAsNumber);
    const runSetup = setup;
    const task = {steps, hardware, controller: new AbortController()};
    job = task;
    refreshButtons();
    find('summary').hidden = true;
    find('running').hidden = true;
    find('figure').hidden = true;
    find('progress').hidden = false;
    find('progress').max = steps;
    find('progress').value = 0;
    status(hardware ? '正在运行实机任务' : mode === 'train' ? '正在训练' : '正在应用模型');
    try {
      const result = hardware
        ? await runHardware(task, mode, saved?.policy)
        : await runCoupling(simulateCoupling(startPosition), {
          policy: saved?.policy, steps, onProgress: reportProgress, signal: task.controller.signal
        });
      storeResult(result, task, mode, name, runSetup);
    } catch (error) {
      if (error.name === 'AbortError') status('已停止');
      else {
        status(error.message, 'error');
        void requestStop(task)?.catch(() => {});
      }
    } finally {
      find('progress').hidden = true;
      find('running').hidden = true;
      job = null;
      refreshButtons();
    }
  }

  for (const [mode, form] of [['train', trainForm], ['apply', applyForm]]) {
    form.addEventListener('submit', event => {
      event.preventDefault();
      void start(mode, form);
    });
  }
  source.addEventListener('change', switchSource);
  modelSelect.addEventListener('change', refreshButtons);
  find('reconnect').addEventListener('click', switchSource);
  stopButton.addEventListener('click', () => {
    if (!job) return;
    job.controller.abort();
    status('正在停止…');
    refreshButtons();
    void requestStop(job)?.catch(() => {});
  });
  window.addEventListener('pagehide', () => {
    if (!job) return;
    job.controller.abort();
    void requestStop(job)?.catch(() => {});
  });
  window.addEventListener('storage', event => {
    if (event.key === 'atom-hub.' + modelsKey) modelOptions();
  });
  if (inStudioWorkspace()) mountDockChild('coupling');
  const lastResult = hubRead(resultKey, null);
  if (lastResult) completedResult(lastResult);
  void switchSource();
}
