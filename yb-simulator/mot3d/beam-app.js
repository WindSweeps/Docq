import { createBeamConfig } from './beam-configs.js';
import {createSimulationWorker} from './simulation-worker.js';
import { compile, radiation } from './beam-physics.js';
import { availableEngines } from './beam-engines.js';
import { createBeamScene } from './beam-scene.js';
import { createCameraView } from './beam-camera-view.js';
import { mountWorkspaceDock } from './beam-dock.js';
import { connectModeLink, inputRows, publishResult, reading } from './studio-snapshot.js';

const byId = id => document.getElementById(id);
const configSelect = byId('beam-config');
const pageUrl = location.protocol === 'about:' ? null : new URL(location.href);
let configId = pageUrl?.searchParams.get('config') ?? configSelect.value;
let {settings, beams} = createBeamConfig(configId);
const drafts = new Map();
let selected = 0;
let nextBeamNumber = beams.length + 1;
let result = null;
let completedSnapshot = null;
let worker = null;
let debounce = 0;
let animation = 0;
let scene;
const radians = Math.PI / 180;
const centers = ['center-x', 'center-y', 'center-z'];
const scalarFields = {waist: 'waistMM', power: 'powerMW', detuning: 'detuningMHz', helicity: 'helicity',
  wavelength: 'wavelengthNM', 'polarization-angle': 'polarizationAngleDeg'};
const selectedBeam = () => beams[selected];
const angleNumber = value => Number(value.toFixed(8));
const displayNumber = value => value.toLocaleString('zh-CN', {maximumFractionDigits: 4});
connectModeLink(byId('open-blue'), 'blue');

mountWorkspaceDock({
  panels: [['editor', '光束编辑', 'beam-editor'], ['scene', '三维场景', 'beam-scene'], ['camera', '荧光相机', 'beam-camera']],
  storagePrefix: 'yb-mot3d-beams-layout-v1-',
  extendLayout: {id: 'camera', beside: 'editor'},
  placePanels(add, compact, host) {
    const editor = add('editor');
    add('scene', editor, compact ? 'within' : 'right');
    add('camera', editor, 'within', true);
    if (!compact) editor.api.setSize({width: Math.min(460, Math.round(host.clientWidth * .37))});
    editor.api.setActive();
  },
});

function selectBeam(index) {
  if (!Number.isInteger(index) || index < 0 || index >= beams.length) return;
  selected = index;
  showSelection();
  if (byId('sim-status').dataset.phase === 'invalid') updatePhysics();
}

const placement = byId('camera-placement');
const views = [...document.querySelectorAll('[data-view]')];
function markView(view) {
  views.forEach(item => item.setAttribute('aria-pressed', String(item.dataset.view === view)));
}
function changePlacement(mode) {
  placement.value = mode || 'none';
  byId('camera-placement-note').hidden = !mode;
  markView(scene.setPlacementMode(mode));
}
scene = createBeamScene(byId('beam-viewport'), {
  onSelect: selectBeam,
  onCameraPlace(kind, point) {
    cameraView.place(kind, point);
    changePlacement(null);
  },
});
const cameraView = createCameraView({
  onPoseChange(camera) {
    scene.setCameraPose(camera);
    placement.disabled = !camera;
    if (!camera) changePlacement(null);
  },
  onInspectionChange() { if (!animation) saveSnapshot(); },
  onFrameChange: inspectFrame,
  isPlaying: () => Boolean(animation),
});
placement.addEventListener('change', () => changePlacement(placement.value === 'none' ? null : placement.value));

function paintBeamList() {
  const buttons = beams.map((beam, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    const wavelength = document.createElement('small');
    button.append(beam.label, wavelength);
    button.addEventListener('click', () => selectBeam(index));
    return button;
  });
  byId('beam-list').replaceChildren(...buttons);
}

function showSelection() {
  const beam = selectedBeam();
  byId('beam-fields').hidden = !beam;
  byId('beam-empty').hidden = Boolean(beam);
  [...byId('beam-list').children].forEach((button, index) => button.setAttribute('aria-pressed', String(index === selected)));
  if (beam) {
    byId('selected-name').textContent = beam.label;
    centers.forEach((id, axis) => { byId(id).value = beam.centerMM[axis]; });
    const [x, y, z] = beam.direction;
    byId('azimuth').value = angleNumber(Math.atan2(y, x) / radians);
    byId('elevation').value = angleNumber(Math.atan2(z, Math.hypot(x, y)) / radians);
    for (const [id, key] of Object.entries(scalarFields)) {
      byId(id).value = beam[key] ?? (id === 'wavelength' ? 399 : 0);
    }
  }
  updateBeamReadouts();
  scene.setBeams(beams, selected);
}

function updateBeamReadouts() {
  const beam = selectedBeam();
  const wavelengths = new Set(beams.map(item => item.wavelengthNM ?? 399));
  byId('blue-key').hidden = !wavelengths.has(399);
  byId('green-key').hidden = !wavelengths.has(556);
  const engineOptions = availableEngines(wavelengths.size > 1 ? 'two-color' : 'blue');
  for (const [i, option] of [...byId('condition-engine').options].entries()) {
    option.textContent = wavelengths.has(556) && wavelengths.size === 1
      ? engineOptions[i].label.replace('399 nm', '556 nm') : engineOptions[i].label;
  }
  byId('beam-count').textContent = beams.length + ' 束';
  byId('total-power').textContent = displayNumber(beams.reduce((sum, item) => sum + item.powerMW, 0)) + ' mW';
  if (!beam) return;
  [...byId('beam-list').children].forEach((button, i) => {
    const wavelength = beams[i].wavelengthNM ?? 399;
    button.dataset.wavelength = wavelength;
    button.title = beams[i].label + ' · ' + wavelength + ' nm';
    button.lastElementChild.textContent = wavelengths.size > 1 ? ' ' + wavelength + ' nm' : '';
  });
  byId('linear-angle-field').hidden = byId('linear-angle-note').hidden = beam.helicity !== 0;
  byId('polarization-angle').disabled = beam.helicity !== 0;
  byId('direction-readout').textContent = '(' + beam.direction.map(value => Number(value.toFixed(5))).join(', ') + ')';
  const compiled = compile({...settings, beams});
  const saturation = compiled.derived.peakS[selected];
  const intensity = saturation * compiled.derived.beamSaturationIntensitiesWPerM2[selected] / 10;
  byId('peak-intensity').textContent = displayNumber(intensity) + ' mW/cm² · s₀ = ' + displayNumber(saturation);
}

function editBeam(event) {
  const input = event.target;
  const beam = selectedBeam();
  if (!beam || !input.matches('input,select')) return;
  if (input.validity.valid) {
    const axis = centers.indexOf(input.id);
    if (axis >= 0) beam.centerMM[axis] = input.valueAsNumber;
    else if (input.id === 'azimuth' || input.id === 'elevation') {
      if (byId('azimuth').validity.valid && byId('elevation').validity.valid) {
        const phi = byId('azimuth').valueAsNumber * radians, theta = byId('elevation').valueAsNumber * radians;
        beam.direction = [Math.cos(theta) * Math.cos(phi), Math.cos(theta) * Math.sin(phi), Math.sin(theta)];
      }
    } else beam[scalarFields[input.id]] = Number(input.value);
    updateBeamReadouts();
    scene.setBeams(beams, selected);
  }
  updatePhysics();
}

byId('beam-fields').addEventListener('input', editBeam);
byId('add-beam').addEventListener('click', () => {
  const presetBeams = createBeamConfig(configId).beams;
  const wavelength = selectedBeam()?.wavelengthNM ?? presetBeams[0].wavelengthNM ?? 399;
  const template = presetBeams.find(item => (item.wavelengthNM ?? 399) === wavelength) ?? selectedBeam();
  beams.push({...template, label: '光束 ' + nextBeamNumber++, centerMM: [0, 0, 0], direction: [1, 0, 0]});
  selected = beams.length - 1;
  listChanged();
});
byId('remove-beam').addEventListener('click', () => {
  beams.splice(selected, 1);
  selected = Math.min(selected, beams.length - 1);
  listChanged();
  if (selected < 0) byId('add-beam').focus();
});
function loadConfig(id, state) {
  configId = id;
  ({settings, beams} = state);
  selected = state.selected ?? 0;
  nextBeamNumber = state.nextBeamNumber ?? beams.length + 1;
  configSelect.value = id;
  byId('config-source').hidden = id !== 'angled-slower-green';
  for (const control of byId('conditions-fields').querySelectorAll('[data-key]')) {
    const {key, index} = control.dataset;
    const value = index === undefined ? settings[key] : settings[key][index];
    if (control.type === 'checkbox') control.checked = value;
    else control.value = value;
  }
  listChanged();
}
configSelect.addEventListener('change', () => {
  const id = configSelect.value;
  drafts.set(configId, {settings, beams, selected, nextBeamNumber});
  if (pageUrl && ['http:', 'https:'].includes(pageUrl.protocol)) {
    pageUrl.searchParams.set('config', id);
    history.replaceState(null, '', pageUrl);
  }
  loadConfig(id, drafts.get(id) ?? createBeamConfig(id));
});
byId('reset-beams').addEventListener('click', () => loadConfig(configId, createBeamConfig(configId)));
function listChanged() {
  paintBeamList();
  showSelection();
  updatePhysics();
}

function conditionField(title, control) {
  const label = document.createElement('label');
  label.append(title, control);
  byId('conditions-fields').append(label);
}
function numberCondition(key, title, min, max, step, index) {
  const input = document.createElement('input');
  input.type = 'number';
  input.dataset.key = key;
  if (index !== undefined) input.dataset.index = index;
  input.id = 'condition-' + key + (index ?? '');
  Object.assign(input, {min, max, step, required: true, value: index === undefined ? settings[key] : settings[key][index]});
  input.addEventListener('input', () => {
    if (input.validity.valid) {
      if (index === undefined) settings[key] = input.valueAsNumber;
      else settings[key][index] = input.valueAsNumber;
    }
    updatePhysics();
  });
  conditionField(title, input);
}
function choiceCondition(key, title, choices) {
  const select = document.createElement('select');
  select.dataset.key = key;
  select.id = 'condition-' + key;
  for (const [value, name] of choices) select.add(new Option(name, value));
  select.value = settings[key];
  select.addEventListener('change', () => { settings[key] = select.value; updatePhysics(); });
  conditionField(title, select);
}

choiceCondition('engine', '散射模型', availableEngines('blue').map(({id, label}) => [id, label]));
choiceCondition('mainAxis', '主线圈轴', [['y', 'Y · 水平'], ['z', 'Z · 竖直']]);
for (const spec of [
  ['mainCurrentA', '主线圈电流 / A', -100, 100, .01],
  ['gradientPerAmp', '主梯度系数 / (G/cm)/A', 0, 1000, .01],
  ['sourceSpeed', '入射纵向均值 / m/s', 0, 500, .01],
  ['sourceSpread', '纵向标准差 / m/s', 0, 100, .01],
  ['sourceTempMK', '横向温度 / mK', 0, 1000, .01],
  ['sourceRadiusMM', '入射位置 RMS / mm', 0, 100, .01],
  ['sourceOffsetYMM', '入射 Y 偏移 / mm', -100, 100, .01],
  ['sourceOffsetZMM', '入射 Z 偏移 / mm', -100, 100, .01],
  ['sourceYawDeg', '冷束方位角 / °', -180, 180, .01],
  ['sourcePitchDeg', '冷束仰角 / °', -90, 90, .01],
  ['sourceDistanceMM', '注入面到原点 / mm', 0, 120, .01],
  ['durationMS', '模拟时长 / ms', .001, 200, .001],
  ['dtUS', '积分步长 / µs', .1, 100, .1],
  ['n', '轨迹数量', 1, 16384, 1],
  ['seed', '随机种子', 0, 4294967295, 1],
]) numberCondition(...spec);
['X', 'Y', 'Z'].forEach((axis, index) => {
  numberCondition('biasCurrentA', axis + ' 偏置电流 / A', '', '', .01, index);
  numberCondition('biasPerAmp', axis + ' 偏置系数 / G/A', '', '', .01, index);
});
for (const [key, title] of [['gravity', '重力'], ['recoil', '光子反冲']]) {
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.dataset.key = key;
  input.checked = settings[key];
  input.addEventListener('change', () => { settings[key] = input.checked; updatePhysics(); });
  conditionField(title, input);
}

function status(phase, message) {
  byId('sim-status').dataset.phase = phase;
  byId('sim-status').textContent = message;
}
function stopPlayback() {
  cancelAnimationFrame(animation);
  animation = 0;
  byId('play').textContent = '播放轨迹';
}
function setFrame(index) {
  const timeline = byId('timeline');
  timeline.value = index;
  timeline.style.setProperty('--fill', (100 * index / (result.frameCount - 1)) + '%');
  byId('frame-time').textContent = (result.times[index] * 1000).toFixed(2) + ' ms';
  scene.setFrame(index);
  cameraView.setFrame(index);
}
function inspectFrame(index) {
  stopPlayback();
  setFrame(index);
  saveSnapshot();
}
byId('timeline').addEventListener('input', event => inspectFrame(event.target.valueAsNumber));
byId('play').addEventListener('click', () => {
  if (animation) {
    stopPlayback();
    saveSnapshot();
    return;
  }
  const last = result.frameCount - 1;
  const start = Number(byId('timeline').value) === last ? 0 : Number(byId('timeline').value);
  const started = performance.now();
  byId('play').textContent = '暂停轨迹';
  function tick(now) {
    const index = Math.min(last, start + Math.floor((now - started) * last / 6500));
    setFrame(index);
    if (index === last) {
      stopPlayback();
      saveSnapshot();
    }
    else animation = requestAnimationFrame(tick);
  }
  animation = requestAnimationFrame(tick);
});
for (const button of views) button.addEventListener('click', () => {
  if (button.dataset.view === 'iso' && placement.value !== 'none') changePlacement(null);
  scene.setView(button.dataset.view);
  markView(button.dataset.view);
});

function beamSnapshot(data, configName, origin) {
  const {params, n, summary} = data;
  const beamRows = params.beams.map(beam => {
    const polarization = beam.helicity === 0 ? '线偏振 ' + beam.polarizationAngleDeg + '°' : '圆偏振 h = ' + beam.helicity;
    return [beam.label, [
      beam.wavelengthNM + ' nm', '束腰中心 (' + beam.centerMM.join(', ') + ') mm',
      '单位方向 (' + beam.direction.map(v => Number(v.toPrecision(10))).join(', ') + ')',
      '束腰半径 ' + beam.waistMM + ' mm', '功率 ' + beam.powerMW + ' mW', '失谐 ' + beam.detuningMHz + ' MHz', polarization,
    ].join(' · ')];
  });
  return {
    title:'¹⁷⁴Yb · ' + configName,
    stats:['末态留存 ' + summary.retained + ' / ' + n, '留存率 ' + reading(100 * summary.retainedFraction, '%')],
    rows:[
      ['光场配置', configName], ['光束数量', String(params.beams.length)],
      ['原点总散射率', reading(origin.totalRate, 's⁻¹')], ['原点 399 nm 散射率', reading(origin.blueRate, 's⁻¹')],
      ['原点 556 nm 散射率', reading(origin.greenRate, 's⁻¹')], ['散射率探测速度', '0 m/s'],
      ...beamRows, ['模拟终点', reading(params.durationMS, 'ms')], ['积分步长', reading(params.dtUS, 'µs')],
      ['散射模型', params.engine], ['主线圈电流 / 标定', params.mainCurrentA + ' A / ' + params.gradientPerAmp + ' G/cm/A'],
      ...inputRows(params),
    ],
    plots:[],
  };
}

function saveSnapshot() {
  if (!completedSnapshot) return;
  const image = cameraView.snapshot();
  if (image) publishResult({...completedSnapshot, rows: [...completedSnapshot.rows, ...image.rows], plots: image.plots});
}

function showResult(data, configName, origin) {
  result = data;
  completedSnapshot = beamSnapshot(data, configName, origin);
  cameraView.setResult(data);
  scene.setResult(data);
  byId('retained').textContent = data.summary.retained + ' / ' + data.n;
  byId('fraction').textContent = (data.summary.retainedFraction * 100).toFixed(2) + '%';
  const {holdMS, radiusMM, speedMS} = data.summary.criterion;
  byId('hold-criterion').textContent = '末段 ' + displayNumber(holdMS) + ' ms 内持续满足 r < ' + radiusMM + ' mm、v < ' + speedMS + ' m/s';
  byId('timeline').max = data.frameCount - 1;
  byId('timeline').disabled = false;
  byId('play').disabled = false;
  setFrame(data.frameCount - 1);
  saveSnapshot();
  status('ready', '计算完成 · CPU · ' + (data.summary.elapsedMS / 1000).toFixed(2) + ' s');
}

function updatePhysics() {
  clearTimeout(debounce);
  worker?.terminate();
  worker = null;
  stopPlayback();
  if (result) scene.setResult(null);
  result = null;
  completedSnapshot = null;
  cameraView.setResult(null);
  byId('timeline').disabled = true;
  byId('play').disabled = true;
  byId('retained').textContent = byId('fraction').textContent = byId('scattering').textContent = '—';
  byId('frame-time').textContent = '— ms';
  byId('hold-criterion').textContent = '';
  const invalid = byId('conditions-fields').querySelector(':invalid') || (selectedBeam() && byId('beam-fields').querySelector(':invalid'));
  if (invalid) {
    status('invalid', '请检查' + (invalid.getAttribute('aria-label') || invalid.closest('label').textContent.trim()) + '。');
    return;
  }
  const params = {...settings, beams};
  const configName = configSelect.selectedOptions[0].textContent;
  const origin = radiation([0, 0, 0], [0, 0, 0], params);
  byId('scattering').textContent = displayNumber(origin.totalRate / 1e6);
  status('pending', '正在计算 ' + settings.n + ' 条原子轨迹…');
  debounce = setTimeout(() => {
    const pending = createSimulationWorker(new URL('./beam-worker.js', import.meta.url));
    worker = pending;
    pending.onmessage = ({data}) => {
      if (pending !== worker) return;
      pending.terminate();
      worker = null;
      showResult(data, configName, origin);
    };
    pending.onerror = event => {
      if (pending !== worker) return;
      pending.terminate();
      worker = null;
      status('error', event.message || '轨迹计算线程未能运行。');
    };
    pending.postMessage(params);
  }, 160);
}

loadConfig(configId, {settings, beams});
