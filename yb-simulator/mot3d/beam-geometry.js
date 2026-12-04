export const BLUE_WAVELENGTH_M = 399e-9;
export const GREEN_WAVELENGTH_M = 555.8e-9;
const horizontalComponent = Math.sqrt(3) / 2;
export const BEAM_DIRECTIONS = Object.freeze([
  [horizontalComponent, 0, .5], [-horizontalComponent, 0, -.5],
  [-horizontalComponent, 0, .5], [horizontalComponent, 0, -.5], [0, 1, 0], [0, -1, 0],
].map(Object.freeze));
export const BEAM_LABELS = Object.freeze(['+V1', '−V1', '+V2', '−V2', '+H', '−H']);
// 圆偏振手性以各束自身的传播方向为准。
export const HELICITIES = Object.freeze([-1, -1, -1, -1, 1, 1]);
export const DEFAULT_LIGHT = Object.freeze({
  detuningMHz: -25, powersMW: Object.freeze([15, 15, 15, 15, 15, 15]), waistMM: 6,
});

export function defaultBeams() {
  return BEAM_LABELS.map((label, i) => ({
    label, wavelengthNM:399, centerMM: [0, 0, 0], direction: [...BEAM_DIRECTIONS[i]],
    waistMM: DEFAULT_LIGHT.waistMM, powerMW: DEFAULT_LIGHT.powersMW[i],
    detuningMHz: DEFAULT_LIGHT.detuningMHz, helicity: HELICITIES[i],
  }));
}

function vector3(value, name) {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) {
    throw new TypeError(`${name}需要三个有限数值。`);
  }
  return [...value];
}

export function normalizeBeams(beams) {
  if (!Array.isArray(beams)) throw new TypeError('需要光束列表。');
  return beams.map(beam => {
    const {label, powerMW, waistMM, detuningMHz, helicity} = beam;
    const {wavelengthNM = 399, polarizationAngleDeg = 0} = beam;
    if (![399, 556].includes(wavelengthNM)) throw new RangeError('波长须为 399 或 556 nm。');
    if (typeof label !== 'string' || !label.trim()) throw new TypeError('需要填写光束名称。');
    if (!Number.isFinite(powerMW) || powerMW < 0 || powerMW > 10000) throw new RangeError('光束功率范围为 0–10000 mW。');
    if (!Number.isFinite(waistMM) || waistMM < .1 || waistMM > 100) throw new RangeError('束腰半径范围为 0.1–100 mm。');
    if (!Number.isFinite(detuningMHz) || Math.abs(detuningMHz) > 500) throw new RangeError('失谐范围为 −500 至 +500 MHz。');
    if (![-1, 0, 1].includes(helicity)) throw new RangeError('偏振须为左旋、右旋或线偏振。');
    if (!Number.isFinite(polarizationAngleDeg)) throw new RangeError('线偏振角度须为有限数值。');
    const centerMM = vector3(beam.centerMM, '束腰中心');
    const direction = vector3(beam.direction, '传播方向');
    const norm = Math.hypot(...direction);
    if (!(norm > 0 && Number.isFinite(norm))) throw new RangeError('需要非零的传播方向。');
    return {...beam, wavelengthNM, polarizationAngleDeg, centerMM, direction: direction.map(value => value / norm)};
  });
}

export function rayleighRangeMM(waistMM, wavelengthNM = 399) {
  const wavelengthM = wavelengthNM === 556 ? GREEN_WAVELENGTH_M : BLUE_WAVELENGTH_M;
  return Math.PI * waistMM ** 2 / (wavelengthM * 1000);
}

function polarizationVector(direction, angleDeg) {
  const [x, y, z] = direction, horizontal = Math.hypot(x, y);
  const zero = horizontal > 8*Number.EPSILON ? [-z*x/horizontal, -z*y/horizontal, horizontal] : [1, 0, 0];
  // 方位角从竖直方向的横向投影开始，依绕传播方向的右手规则增加。
  const quarter = [y*zero[2]-z*zero[1], z*zero[0]-x*zero[2], x*zero[1]-y*zero[0]];
  const angle = angleDeg * Math.PI / 180;
  return zero.map((value, i) => value*Math.cos(angle) + quarter[i]*Math.sin(angle));
}

export function compileBeamProfile(beam) {
  return {
    center: beam.centerMM.map(value => value * .001),
    direction: beam.direction,
    polarization: beam.helicity === 0 ? polarizationVector(beam.direction, beam.polarizationAngleDeg ?? 0) : null,
    inverseWaistSquared: 1 / (beam.waistMM * .001) ** 2,
    inverseRayleigh: 1000 / rayleighRangeMM(beam.waistMM, beam.wavelengthNM),
    detuning: 2 * Math.PI * beam.detuningMHz * 1e6,
  };
}

export function relativeIntensity(profile, x, y, z) {
  const [dx, dy, dz] = profile.direction;
  const rx = x - profile.center[0], ry = y - profile.center[1], rz = z - profile.center[2];
  const axial = dx * rx + dy * ry + dz * rz;
  const transverseSquared = (rx - axial * dx) ** 2 + (ry - axial * dy) ** 2 + (rz - axial * dz) ** 2;
  const waistRatioSquared = 1 / (1 + (axial * profile.inverseRayleigh) ** 2);
  return waistRatioSquared * Math.exp(-2 * transverseSquared * profile.inverseWaistSquared * waistRatioSquared);
}
