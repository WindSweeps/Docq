import { CAMERA_DEFAULTS, validateCamera } from './beam-camera-model.js';
import { createSimulationWorker } from './simulation-worker.js';
import { reading } from './studio-snapshot.js';

const byId = id => document.getElementById('camera-' + id);
const axes = ['x', 'y', 'z'];
const fields = {fov: 'fovDeg', aperture: 'apertureMM', exposure: 'exposureMS', efficiency: 'efficiency', psf: 'psfSigmaPX'};
const coords = (kind, axis) => byId(kind + '-' + axis);

export function createCameraView({onPoseChange, onInspectionChange, onFrameChange, isPlaying}) {
  const canvas = byId('image'), ctx = canvas.getContext('2d', {alpha: false});
  const timeline = byId('timeline');
  const worker = createSimulationWorker(new URL('./beam-camera-worker.js', import.meta.url));
  const status = byId('status');
  let requestId = 0, revision = 0, busy = false, queued = null;
  let camera = structuredClone(CAMERA_DEFAULTS);
  let result = null, frame = -1, exposure = null;
  let invalidReason = '';
  for (const kind of ['position', 'target']) {
    for (const [i, axis] of axes.entries()) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      Object.assign(input, {id: 'camera-' + kind + '-' + axis, type: 'number', required: true, step: 'any', value: camera[kind + 'MM'][i]});
      input.setAttribute('aria-label', (kind === 'position' ? '相机位置 ' : '瞄准点 ') + axis.toUpperCase() + '，mm');
      label.append(axis.toUpperCase(), input);
      byId(kind).append(label);
    }
  }
  for (const [id, key] of Object.entries(fields)) byId(id).value = id === 'efficiency' ? 100 * camera[key] : camera[key];
  byId('band').value = camera.band;

  function dispatch() {
    if (busy || !queued) return;
    busy = true;
    worker.postMessage(queued);
    queued = null;
  }
  function display(keepImage = false) {
    requestId++;
    queued = null;
    exposure = null;
    if (camera) {
      const distance = Math.hypot(...camera.positionMM.map((v, i) => v - camera.targetMM[i]));
      const width = 2 * distance * Math.tan(camera.fovDeg * Math.PI / 360);
      byId('scale').textContent = '瞄准面视野宽 ' + reading(width, 'mm') + ' · ' + reading(width / camera.size, 'mm/像素');
    } else byId('scale').textContent = '瞄准面视野 —';
    delete byId('signal').dataset.electrons;
    if (!keepImage || !result || !camera) {
      ctx.fillStyle = 'black';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      for (const id of ['signal', 'peak', 'window']) byId(id).textContent = '—';
    }
    if (!result || !camera || frame < 0) {
      status.dataset.phase = invalidReason ? 'invalid' : 'empty';
      status.textContent = invalidReason || '等待有效的轨迹计算结果';
      return;
    }
    status.dataset.phase = 'pending';
    status.textContent = '正在计算当前曝光';
    queued = {id: requestId, revision, endMS: result.times[frame] * 1000, camera};
    dispatch();
  }
  worker.onmessage = ({data}) => {
    busy = false;
    const current = data.id === requestId;
    if (!current && !(isPlaying() && data.revision === revision)) {
      dispatch();
      return;
    }
    exposure = current ? data : null;
    const {size, signal, peak, counts, startMS, endMS} = data;
    if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
    const pixels = ctx.createImageData(size, size);
    for (let i = 0; i < signal.length; i++) {
      const level = peak > 0 ? Math.round(255 * signal[i] / peak) : 0;
      pixels.data[4*i] = pixels.data[4*i+1] = pixels.data[4*i+2] = level;
      pixels.data[4*i+3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    byId('signal').dataset.electrons = String(counts.signal);
    byId('signal').textContent = reading(counts.signal, 'e⁻');
    byId('peak').textContent = reading(peak);
    byId('window').textContent = reading(startMS) + ' – ' + reading(endMS, 'ms');
    if (current) {
      status.dataset.phase = 'ready';
      status.textContent = counts.signal > 0 ? '' : '当前曝光和波段内的期望信号为零';
      onInspectionChange();
    }
    dispatch();
  };
  worker.onerror = event => {
    busy = false;
    status.dataset.phase = 'error';
    status.textContent = event.message || '荧光成像线程未能运行。';
    dispatch();
  };
  function edit() {
    revision++;
    const next = {...CAMERA_DEFAULTS, band: byId('band').value};
    for (const kind of ['position', 'target']) next[kind + 'MM'] = axes.map(axis => coords(kind, axis).valueAsNumber);
    for (const [id, key] of Object.entries(fields)) next[key] = byId(id).valueAsNumber / (id === 'efficiency' ? 100 : 1);
    try {
      validateCamera(next);
      camera = next;
      invalidReason = '';
    } catch (error) {
      if (!(error instanceof RangeError || error instanceof TypeError)) throw error;
      invalidReason = error.message;
      camera = null;
    }
    onPoseChange(camera);
    display();
  }
  byId('settings').addEventListener('input', edit);
  byId('band').addEventListener('change', edit);
  timeline.addEventListener('input', () => onFrameChange(timeline.valueAsNumber));
  onPoseChange(camera);
  return {
    place(kind, point) {
      axes.forEach((axis, i) => {
        const input = coords(kind, axis);
        if (input.valueAsNumber !== point[i]) input.value = Number(point[i].toFixed(6));
      });
      edit();
    },
    setResult(data) {
      revision++;
      if (data) {
        const {n, times, frames, framePhotons, frameGreenPhotons, inactiveTimes} = data;
        worker.postMessage({type: 'trajectories', result: {n, times, frames, framePhotons, frameGreenPhotons, inactiveTimes}});
      } else if (result) worker.postMessage({type: 'trajectories', result: null});
      result = data;
      frame = -1;
      timeline.disabled = !data;
      timeline.max = data ? data.frameCount - 1 : 1;
      timeline.value = 0;
      byId('time').textContent = '—';
      if (!data) display();
    },
    setFrame(index) {
      if (index === frame) return;
      frame = index;
      timeline.value = index;
      timeline.style.setProperty('--fill', (100 * index / Math.max(1, result.frameCount - 1)) + '%');
      byId('time').textContent = reading(result.times[index] * 1000, 'ms');
      display(true);
    },
    snapshot() {
      if (!exposure) return null;
      const {counts, peak, startMS, endMS} = exposure;
      const band = byId('band').selectedOptions[0].text;
      return {
        rows: [
          ['相机位置 (X, Y, Z)', camera.positionMM.join(', ') + ' mm'], ['相机瞄准点 (X, Y, Z)', camera.targetMM.join(', ') + ' mm'],
          ['相机视场全角 / 入瞳直径', camera.fovDeg + '° / ' + camera.apertureMM + ' mm'],
          ['探测效率 / 点扩散 σ', reading(100 * camera.efficiency, '%') + ' / ' + camera.psfSigmaPX + ' 像素'],
          ['曝光设置 / 实际曝光区间', camera.exposureMS + ' ms / ' + reading(startMS) + ' – ' + reading(endMS, 'ms')],
          ['相机波段 / 期望光电子数', band + ' / ' + reading(counts.signal, 'e⁻')],
          ['399 nm / 556 nm 光电子数', reading(counts.blue, 'e⁻') + ' / ' + reading(counts.green, 'e⁻')],
          ['荧光图像白色对应峰值', reading(peak, 'e⁻/像素')],
        ],
        plots: [{name: '冷却荧光 · ' + band, src: canvas.toDataURL('image/png')}],
      };
    },
  };
}
