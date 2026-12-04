import { defaultBeams } from './beam-geometry.js';
import { DEFAULTS } from './beam-physics.js';

export function createBeamConfig(id) {
  const settings = structuredClone(DEFAULTS);
  const beams = defaultBeams();
  if (id === 'blue-mot') return {settings, beams};
  if (id !== 'angled-slower-green') throw new RangeError('未知的光场配置。');

  // 保留接收腔的 120° 光轴和水平 Y 主线圈，绿光采用连续装载条件。
  const green = beams.map(beam => ({
    ...beam, wavelengthNM: 556, waistMM: 5.6, powerMW: 60, detuningMHz: -6.55,
  }));
  const angle = 22.5 * Math.PI / 180;
  const slowing = [1, -1].map((side, i) => ({
    label: ['减速 A', '减速 B'][i], wavelengthNM: 399, centerMM: [-18, 0, 0],
    direction: [-Math.cos(angle), side * Math.sin(angle), 0], waistMM: 3, powerMW: 8.4,
    detuningMHz: -90, helicity: 0, polarizationAngleDeg: 0,
  }));
  settings.mainCurrentA = Number((4.9 / settings.gradientPerAmp).toFixed(8));
  settings.engine = 'rate-equations';
  settings.durationMS = 40;
  return {settings, beams: [...green, ...slowing]};
}
