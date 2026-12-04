import { BLUE_DECAY_RATE, GREEN_DECAY_RATE, DARK_BRANCHES, EMISSION_BRANCHES, branchDraws } from './beam-branching.js';
import { defaultEngine, validateEngine } from './beam-engines.js';
import {
  BEAM_DIRECTIONS, BLUE_WAVELENGTH_M, GREEN_WAVELENGTH_M, DEFAULT_LIGHT, HELICITIES,
  compileBeamProfile, normalizeBeams, relativeIntensity,
} from './beam-geometry.js';
import {makeBand, evaluateBands, greenRecoilFluctuation, sumScatteringRates} from './beam-bands.js';
export { BEAM_DIRECTIONS, BEAM_LABELS, HELICITIES } from './beam-geometry.js';

/** ¹⁷⁴Yb J=0 → J′=1，内部使用 SI 单位。 */
export const CONSTANTS = Object.freeze({
  h: 6.62607015e-34, hbar: 6.62607015e-34 / (2 * Math.PI),
  kB: 1.380649e-23, c: 299792458, muB: 9.2740100657e-24,
  mass: 173.93886755 * 1.66053906892e-27,
  wavelength: BLUE_WAVELENGTH_M, gamma: BLUE_DECAY_RATE, gravity: 9.80665,
});
const C = CONSTANTS, K = 2 * Math.PI / C.wavelength;
const RECOIL = C.hbar * K / C.mass;
export const BLUE_TRANSITION = Object.freeze({ k: K, gamma: C.gamma, lande: 1, recoil: RECOIL });
const greenK = 2 * Math.PI / GREEN_WAVELENGTH_M;
export const GREEN_TRANSITION = Object.freeze({k:greenK, gamma:GREEN_DECAY_RATE, lande:1.5, recoil:C.hbar*greenK/C.mass});
export function saturationIntensity(transition) {
  const wavelength = 2 * Math.PI / transition.k;
  return Math.PI * C.h * C.c * transition.gamma / (3 * wavelength ** 3);
}
const ISAT = saturationIntensity(BLUE_TRANSITION), GREEN_ISAT = saturationIntensity(GREEN_TRANSITION);
const blueDarkProbability = DARK_BRANCHES.blueP0 + DARK_BRANCHES.blueP2;
const greenToBlueDarkRatio = DARK_BRANCHES.greenP0 / blueDarkProbability;
const referencePairCount = BEAM_DIRECTIONS.length / 2;

// 暗态抽样独立于反冲随机数。1 表示 ³P₀，2 表示 ³P₂。
export function sampleBlueBranch(seed, atomIndex) {
  const {threshold, choice} = branchDraws(seed, atomIndex);
  return {photonBudget:threshold / blueDarkProbability, choice, target:choice * blueDarkProbability < DARK_BRANCHES.blueP0 ? 1 : 2};
}
export const DEFAULTS = Object.freeze({
  engine: defaultEngine,
  ...DEFAULT_LIGHT,
  mainCurrentA: 3, gradientPerAmp: 10, mainAxis: 'y',
  biasCurrentA: Object.freeze([0, 0, 0]), biasPerAmp: Object.freeze([1, 1, 1]),
  gravity: true, recoil: true, sourceSpeed: 40, sourceSpread: 14.7,
  sourceRadiusMM: 1, sourceTempMK: 4, sourceYawDeg: 0, sourcePitchDeg: 0,
  sourceOffsetYMM: 0, sourceOffsetZMM: 0, sourceDistanceMM: 30,
  n: 192, durationMS: 20, seed: 399174, dtUS: 5,
});

function normalize(input = {}) {
  const p = { ...DEFAULTS, ...input };
  validateEngine(p.engine);
  for (const [key, len] of [['powersMW', 6], ['biasCurrentA', 3], ['biasPerAmp', 3]]) {
    if (!Array.isArray(p[key]) || p[key].length !== len || p[key].some(v => !Number.isFinite(v)))
      throw new TypeError(`${key} requires ${len} finite numbers`);
    p[key] = [...p[key]];
  }
  const ranges = { detuningMHz: [-500, 500], waistMM: [.1, 100], mainCurrentA: [-100, 100],
    gradientPerAmp: [0, 1000], sourceSpeed: [0, 500], sourceSpread: [0, 100],
    sourceRadiusMM: [0, 100], sourceTempMK: [0, 1000], sourceYawDeg: [-180, 180],
    sourcePitchDeg: [-90, 90], sourceOffsetYMM: [-100, 100], sourceOffsetZMM: [-100, 100],
    sourceDistanceMM: [0, 120], n: [1, 16384], durationMS: [.001, 200],
    seed: [0, 4294967295], dtUS: [.1, 100] };
  for (const [key, [lo, hi]] of Object.entries(ranges))
    if (!Number.isFinite(p[key]) || p[key] < lo || p[key] > hi) throw new RangeError(`Invalid ${key}`);
  if (!Number.isInteger(p.n) || !Number.isInteger(p.seed)) throw new RangeError('n and seed must be integers');
  if (p.powersMW.some(v => v < 0 || v > 10000)) throw new RangeError('powersMW must be nonnegative');
  if (!['y', 'z'].includes(p.mainAxis)) throw new RangeError('mainAxis must be y or z');
  if (typeof p.gravity !== 'boolean' || typeof p.recoil !== 'boolean') throw new TypeError('gravity and recoil must be Boolean');
  if (p.beams !== undefined) p.beams = normalizeBeams(p.beams);
  return p;
}

export function magneticCenterMM(gradientGPerCm, tensor, biasG) {
  if (gradientGPerCm === 0) return null;
  return biasG.map((field, axis) => -10 * field / (gradientGPerCm * tensor[axis]));
}

export function derive(input = {}) {
  return deriveNormalized(normalize(input));
}

function deriveNormalized(p) {
  const gradientGPerCm = p.mainCurrentA * p.gradientPerAmp;
  const gradientTeslaPerM = gradientGPerCm * .01;
  const mainTensor = p.mainAxis === 'y' ? [-.5, 1, -.5] : [-.5, -.5, 1];
  const biasG = p.biasCurrentA.map((v, i) => v * p.biasPerAmp[i]);
  const biasTesla = biasG.map(v => v * 1e-4);
  const zeroUnique = gradientTeslaPerM !== 0;
  const zeroMM = magneticCenterMM(gradientGPerCm, mainTensor, biasG) ?? (biasTesla.every(v => v === 0) ? [0, 0, 0] : null);
  const powers = p.beams ? p.beams.map(beam => beam.powerMW) : p.powersMW;
  const beamSaturationIntensitiesWPerM2 = powers.map((_, i) => p.beams?.[i].wavelengthNM === 556 ? GREEN_ISAT : ISAT);
  const peakS = powers.map((power, i) => {
    const waistMM = p.beams ? p.beams[i].waistMM : p.waistMM;
    return 2 * power * 1e-3 / (Math.PI * (waistMM * 1e-3) ** 2 * beamSaturationIntensitiesWPerM2[i]);
  });
  return { gradientGPerCm, gradientTeslaPerM, biasG, biasTesla, zeroMM, zeroUnique,
    mainAxis: p.mainAxis, mainAxisUnit: p.mainAxis === 'y' ? [0, 1, 0] : [0, 0, 1], mainTensor,
    totalPowerMW: powers.reduce((a, b) => a + b, 0), peakS,
    beamSaturationIntensitiesWPerM2, saturationIntensityWPerM2: ISAT, recoilVelocityMS: RECOIL };
}

function absorptionPairs(directions) {
  const pairs = [];
  for (let j = 0; j < directions.length; j += 2) {
    const first = directions[j], second = directions[j + 1];
    const sum = second && first.map((value, axis) => value + second[axis]);
    pairs.push({index: 3 + j, first, sum: sum?.some(value => value !== 0) ? sum : null});
  }
  return pairs;
}

export function compile(input = {}) {
  if (input?._mot3dCompiled === true) return input;
  const params = normalize(input), d = deriveNormalized(params);
  const directions = params.beams ? params.beams.map(beam => beam.direction) : BEAM_DIRECTIONS;
  const model = { _mot3dCompiled: true, params, derived: d,
    directions,
    helicities: params.beams ? params.beams.map(beam => beam.helicity) : HELICITIES,
    profiles: params.beams ? params.beams.map(compileBeamProfile) : null,
    sublevelRates: params.engine === 'rate-equations' ? new Float64Array(3 * directions.length) : null,
    fieldSlope: d.mainTensor.map(v => v * d.gradientTeslaPerM), bias: d.biasTesla,
    peakS: d.peakS, inverseWaistSquared: 1 / (params.waistMM * 1e-3) ** 2,
    detuning: 2 * Math.PI * params.detuningMHz * 1e6,
    gravityZ: params.gravity ? -C.gravity : 0 };
  if (params.beams?.some(beam => beam.wavelengthNM === 556)) {
    const blue = makeBand(model, 399, BLUE_TRANSITION), green = makeBand(model, 556, GREEN_TRANSITION);
    model.bands = {blue, green, lines:[blue, green], scales:new Float64Array(2)};
  }
  model.absorptionPairs = absorptionPairs(model.bands?.blue.directions ?? directions);
  return model;
}

export function fieldAt(pos, paramsOrCompiled = {}) {
  const c = compile(paramsOrCompiled);
  return pos.map((v, i) => c.fieldSlope[i] * v + c.bias[i]);
}

// 输出依次为三个方向的光加速度和每束光的散射率。
export function evaluate(x, y, z, vx, vy, vz, c, out, s, transition = BLUE_TRANSITION, spectrum) {
  if (c.bands) {
    if (spectrum) throw new RangeError('双色逐束频谱须分别选择光学跃迁。');
    return evaluateBands(x, y, z, vx, vy, vz, c.bands, out, s, evaluateLine);
  }
  return evaluateLine(x, y, z, vx, vy, vz, c, out, s, transition, spectrum);
}

function evaluateLine(x, y, z, vx, vy, vz, c, out, s, transition, spectrum) {
  const { k, gamma, lande, recoil } = transition;
  const {directions, helicities, profiles} = c;
  let saturation = 1;
  if (profiles) {
    for (let j = 0; j < profiles.length; j++) {
      s[j] = c.peakS[j] * relativeIntensity(profiles[j], x, y, z);
      saturation += s[j];
    }
  } else {
    const r2 = x*x + y*y + z*z;
    for (let j = 0; j < directions.length; j++) {
      const d = directions[j], parallel = d[0]*x + d[1]*y + d[2]*z;
      s[j] = c.peakS[j] * Math.exp(-2 * Math.max(0, r2 - parallel*parallel) * c.inverseWaistSquared);
      saturation += s[j];
    }
  }
  const bx = c.fieldSlope[0]*x + c.bias[0], by = c.fieldSlope[1]*y + c.bias[1], bz = c.fieldSlope[2]*z + c.bias[2];
  const b = Math.hypot(bx, by, bz), zeeman = lande * C.muB * b / C.hbar;
  if (spectrum) {
    spectrum.fieldTesla = b;
    spectrum.zeeman = zeeman;
  }
  const sublevelRates = c.sublevelRates;
  let minusSum = 0, piSum = 0, plusSum = 0;
  for (let j = 0; j < directions.length; j++) {
    const d = directions[j];
    const cosine = b > 0 ? Math.max(-1, Math.min(1, (d[0]*bx+d[1]*by+d[2]*bz) / b)) : (sublevelRates ? d[1] : 0);
    const hc = helicities[j] * cosine;
    const doppler = k*(d[0]*vx+d[1]*vy+d[2]*vz);
    const detuning = profiles ? profiles[j].detuning : c.detuning;
    const dp = 2 * (detuning - doppler - zeeman) / gamma;
    const dz = dp + 2 * zeeman / gamma, dm = dz + 2 * zeeman / gamma;
    let plus = .25*(1+hc)**2, pi = .5*(1-cosine*cosine), minus = .25*(1-hc)**2;
    if (helicities[j] === 0) {
      const e = profiles[j].polarization;
      const projection = b > 0 ? (e[0]*bx + e[1]*by + e[2]*bz)/b : e[1];
      pi = Math.min(1, projection*projection);
      plus = minus = (1-pi)/2;
    }
    if (sublevelRates) {
      const offset = 3*j, halfS = .5*s[j];
      sublevelRates[offset] = halfS * minus / (1 + dm*dm);
      sublevelRates[offset+1] = halfS * pi / (1 + dz*dz);
      sublevelRates[offset+2] = halfS * plus / (1 + dp*dp);
      minusSum += sublevelRates[offset];
      piSum += sublevelRates[offset+1];
      plusSum += sublevelRates[offset+2];
    } else {
      out[3+j] = .5 * gamma * s[j] * (
        plus / (saturation+dp*dp) + pi / (saturation+dz*dz) + minus / (saturation+dm*dm));
    }
    if (spectrum) {
      spectrum.doppler[j] = doppler;
      const offset = 3*j;
      spectrum.detuning[offset] = dm * gamma / 2;
      spectrum.detuning[offset+1] = dz * gamma / 2;
      spectrum.detuning[offset+2] = dp * gamma / 2;
      spectrum.polarization[offset] = minus;
      spectrum.polarization[offset+1] = pi;
      spectrum.polarization[offset+2] = plus;
    }
  }
  if (sublevelRates) {
    // 对每个磁子能级求解吸收、受激发射与自发衰变的局部稳态平衡。
    const minusFactor = 1/(1+minusSum), piFactor = 1/(1+piSum), plusFactor = 1/(1+plusSum);
    const decayFromGround = gamma/(1 + minusSum*minusFactor + piSum*piFactor + plusSum*plusFactor);
    for (let j = 0; j < directions.length; j++) {
      const offset = 3*j;
      out[3+j] = decayFromGround * (sublevelRates[offset]*minusFactor +
        sublevelRates[offset+1]*piFactor + sublevelRates[offset+2]*plusFactor);
    }
  }
  let ax = 0, ay = 0, az = 0;
  for (let j = 0; j < directions.length; j++) {
    const rate = out[3+j], d = directions[j];
    ax += recoil * rate * d[0]; ay += recoil * rate * d[1]; az += recoil * rate * d[2];
  }
  out[0] = ax; out[1] = ay; out[2] = az;
  return out;
}

export function radiation(pos, vel, paramsOrCompiled = {}) {
  const c = compile(paramsOrCompiled), out = new Float64Array(3 + c.directions.length);
  validateEngine(c.params.engine);
  evaluate(...pos, ...vel, c, out, new Float64Array(c.directions.length));
  const totalRate = out.subarray(3).reduce((a, b) => a + b, 0);
  return { acceleration: Array.from(out.subarray(0, 3)), rates: Array.from(out.subarray(3)),
    blueRate:c.bands ? c.bands.blue.rate : totalRate, greenRate:c.bands?.green.rate ?? 0, totalRate };
}
export function opticalAcceleration(pos, vel, paramsOrCompiled = {}) {
  return radiation(pos, vel, paramsOrCompiled).acceleration;
}
export function acceleration(pos, vel, paramsOrCompiled = {}) {
  const c = compile(paramsOrCompiled), a = opticalAcceleration(pos, vel, c);
  a[2] += c.gravityZ;
  return a;
}

export function random(seed) {
  let state = seed >>> 0, spare = null;
  const uniform = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  return { uniform, normal() {
    if (spare !== null) { const s = spare; spare = null; return s; }
    const r = Math.sqrt(-2 * Math.log(Math.max(uniform(), 1e-15))), a = 2*Math.PI*uniform();
    spare = r*Math.sin(a); return r*Math.cos(a);
  } };
}

export function sampleInitialStates(input = {}, mass = C.mass) {
  const p = normalize(input);
  const rng = random(p.seed), states = new Float64Array(p.n * 6);
  const yaw = p.sourceYawDeg * Math.PI/180, pitch = p.sourcePitchDeg * Math.PI/180;
  const d = [Math.cos(yaw)*Math.cos(pitch), Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch)];
  const e1 = [-Math.sin(yaw), Math.cos(yaw), 0];
  const e2 = [-Math.cos(yaw)*Math.sin(pitch), -Math.sin(yaw)*Math.sin(pitch), Math.cos(pitch)];
  const thermal = Math.sqrt(C.kB * p.sourceTempMK * 1e-3 / mass);
  for (let i = 0; i < p.n; i++) {
    const o = i*6;
    states[o] = -p.sourceDistanceMM * 1e-3;
    states[o+1] = (p.sourceOffsetYMM + p.sourceRadiusMM*rng.normal()) * 1e-3;
    states[o+2] = (p.sourceOffsetZMM + p.sourceRadiusMM*rng.normal()) * 1e-3;
    // A directed source uses a normal longitudinal distribution conditioned on v_parallel >= 0.
    let longitudinal;
    do { longitudinal = p.sourceSpeed + p.sourceSpread*rng.normal(); } while (longitudinal < 0);
    const vt1 = thermal*rng.normal(), vt2 = thermal*rng.normal();
    for (let a=0;a<3;a++) states[o+3+a] = longitudinal*d[a] + vt1*e1[a] + vt2*e2[a];
  }
  return states;
}

/** options.initialStates: optional flat [x,y,z,vx,vy,vz] per atom, SI, for controlled tests. */
export function simulate(input = {}, options = {}) {
  const started = performance.now(), c = compile(input), p = c.params, n = p.n;
  validateEngine(p.engine);
  const frameCount = options.frameCount ?? 120;
  if (!Number.isInteger(frameCount) || frameCount < 2 || frameCount > 1000) throw new RangeError('Invalid frameCount');
  const initial = options.initialStates ? Float64Array.from(options.initialStates) : sampleInitialStates(p);
  if (initial.length !== n*6 || initial.some(v => !Number.isFinite(v))) throw new TypeError('initialStates must contain n*6 finite SI values');
  const duration = p.durationMS*1e-3, steps = Math.ceil(duration/(p.dtUS*1e-6)), dt = duration/steps;
  const hold = Math.min(.005, duration), holdStart = duration-hold, radius = .003, speedLimit = 1;
  const domainRadius = .15; // computational termination sphere, not a physical aperture
  const frames = new Float32Array(frameCount*n*3), frameAlive = new Uint8Array(frameCount*n);
  const framePhotons = new Float32Array(frameCount*n);
  const inactiveTimes = new Float64Array(n).fill(Infinity);
  const frameGreenPhotons = p.beams && new Float32Array(frameCount*n);
  const times = Float64Array.from({ length: frameCount }, (_, i) => duration*i/(frameCount-1));
  const finalPositions = new Float64Array(n*3), finalVelocities = new Float64Array(n*3);
  const alive = new Uint8Array(n), retained = new Uint8Array(n), darkState = new Uint8Array(n);
  const beamCount = c.directions.length;
  const out = new Float64Array(3 + beamCount), mid = new Float64Array(3 + beamCount), s = new Float64Array(beamCount);
  const blueOutput = c.bands?.blue.output ?? mid, green = c.bands?.green;
  const greenKick = new Float64Array(3);
  for (let i=0;i<n;i++) {
    let [x,y,z,vx,vy,vz] = initial.subarray(i*6,i*6+6), nextFrame = 1, live = true, held = true;
    let integratedBlue = 0, integratedGreen = 0;
    const branch = sampleBlueBranch(p.seed, i);
    const atomSeed = (p.seed ^ Math.imul(i+1, 0x9E3779B1) ^ 0xA341316C) >>> 0;
    const rng = random(atomSeed), greenRng = green && random(atomSeed ^ 0x2A239213);
    const recoilPairs = c.absorptionPairs.map((pair, j) => ({
      ...pair,
      along: j < referencePairCount ? rng : random(atomSeed ^ Math.imul(2*j + 1, 0x91E10DA5)),
      across: pair.sum && random(atomSeed ^ Math.imul(2*j + 2, 0x91E10DA5)),
    }));
    frames.set([x,y,z], i*3); frameAlive[i] = 1;
    if (holdStart === 0 && (Math.hypot(x,y,z)>=radius || Math.hypot(vx,vy,vz)>=speedLimit)) held = false;
    for (let step=0;step<steps;step++) {
      const time = (step+1)*dt, oldX=x,oldY=y,oldZ=z;
      let stepBlue = 0, stepGreen = 0, brightFraction = 1, entersDark = false;
      if (live) {
        evaluate(x,y,z,vx,vy,vz,c,out,s);
        const hx=x+.5*dt*vx,hy=y+.5*dt*vy,hz=z+.5*dt*vz;
        const hvx=vx+.5*dt*out[0],hvy=vy+.5*dt*out[1],hvz=vz+.5*dt*(out[2]+c.gravityZ);
        evaluate(hx,hy,hz,hvx,hvy,hvz,c,mid,s);
        const blueRate = c.bands ? c.bands.blue.rate : sumScatteringRates(mid), greenRate = green?.rate ?? 0;
        // 两条跃迁按各自分支比累积暗态光学深度，阈值使用蓝光散射次数为单位。
        const hazardRate = blueRate + greenRate * greenToBlueDarkRatio;
        const remaining = branch.photonBudget - (integratedBlue + integratedGreen * greenToBlueDarkRatio);
        if (hazardRate > 0 && hazardRate * dt >= remaining) {
          entersDark = true;
          brightFraction = Math.max(0, remaining) / (hazardRate * dt);
        }
        const brightDt = dt * brightFraction;
        stepBlue = blueRate * brightDt;
        stepGreen = greenRate * brightDt;
        x += brightDt*(vx+.5*brightDt*out[0]);
        y += brightDt*(vy+.5*brightDt*out[1]);
        z += brightDt*(vz+.5*brightDt*(out[2]+c.gravityZ));
        vx += brightDt*mid[0]; vy += brightDt*mid[1]; vz += brightDt*(mid[2]+c.gravityZ);
        if (p.recoil) {
          for (const pair of recoilPairs) {
            const rate1 = blueOutput[pair.index], rate2 = blueOutput[pair.index + 1] ?? 0, rate = rate1 + rate2;
            const kick = RECOIL*Math.sqrt(rate*brightDt)*pair.along.normal(), d = pair.first;
            vx += kick*d[0]; vy += kick*d[1]; vz += kick*d[2];
            // 旋转两束独立吸收噪声的基底，使方向微调时共用原随机数。
            // 两个独立高斯项的协方差之和为 R₁ d₁d₁ᵀ + R₂ d₂d₂ᵀ。
            if (pair.across) {
              const transverse = pair.across.normal();
              if (rate > 0) {
                const correction = RECOIL * Math.sqrt(rate1 * rate2 * brightDt / rate) * transverse - (rate2 / rate) * kick;
                vx += correction * pair.sum[0]; vy += correction * pair.sum[1]; vz += correction * pair.sum[2];
              }
            }
          }
          // 每步在主随机流中预留三对吸收反冲，发射反冲的抽样位置固定。
          for (let j = recoilPairs.length; j < referencePairCount; j++) rng.normal();
          const emission = RECOIL*Math.sqrt(stepBlue/3);
          vx += emission*rng.normal(); vy += emission*rng.normal(); vz += emission*rng.normal();
          if (greenRate > 0) {
            greenRecoilFluctuation(green, brightDt, greenRng, greenKick);
            vx += greenKick[0]; vy += greenKick[1]; vz += greenKick[2];
          }
        }
        const inDomain = Math.hypot(x,y,z) <= domainRadius && Number.isFinite(vx+vy+vz+x+y+z);
        entersDark = entersDark && inDomain;
        if (entersDark) {
          let target = branch.target;
          if (greenRate > 0) {
            const draw = branch.choice * (blueRate*blueDarkProbability + greenRate*DARK_BRANCHES.greenP0);
            target = draw >= blueRate*DARK_BRANCHES.blueP0 && draw < blueRate*blueDarkProbability ? 2 : 1;
          }
          darkState[i] = target;
        }
        live = inDomain && !entersDark;
        if (!live) inactiveTimes[i] = time - dt + brightFraction * dt;
        if (time >= holdStart-1e-15 && (!live || Math.hypot(x,y,z)>=radius || Math.hypot(vx,vy,vz)>=speedLimit)) held = false;
      }
      while (nextFrame < frameCount && times[nextFrame] <= time+1e-14) {
        const f = Math.max(0, Math.min(1, (times[nextFrame]-(time-dt))/dt)), o=(nextFrame*n+i)*3;
        const progress = brightFraction > 0 ? Math.min(1, f / brightFraction) : 0;
        frames[o] = oldX+progress*(x-oldX); frames[o+1] = oldY+progress*(y-oldY); frames[o+2] = oldZ+progress*(z-oldZ);
        const bluePhotons = integratedBlue + progress*stepBlue;
        framePhotons[nextFrame*n+i] = bluePhotons * EMISSION_BRANCHES.blue399;
        if (frameGreenPhotons) {
          frameGreenPhotons[nextFrame*n+i] = bluePhotons * EMISSION_BRANCHES.blue556 +
            (integratedGreen + progress*stepGreen) * EMISSION_BRANCHES.green556;
        }
        frameAlive[nextFrame*n+i] = Number(live || (entersDark && f < brightFraction)); nextFrame++;
      }
      integratedBlue += stepBlue;
      integratedGreen += stepGreen;
    }
    finalPositions.set([x,y,z],i*3); finalVelocities.set([vx,vy,vz],i*3);
    alive[i] = live ? 1 : 0; retained[i] = live && held ? 1 : 0;
  }
  return finishSimulation(c, initial, {
    n, frameCount, frames, frameAlive, framePhotons, ...(frameGreenPhotons && {frameGreenPhotons}),
    times, inactiveTimes, finalPositions, finalVelocities, alive, retained, darkState,
  }, started);
}

export function finishSimulation(c, initial, output, started) {
  const p = c.params;
  const { n, finalPositions, finalVelocities, alive, retained, darkState } = output;
  const hold = Math.min(.005, p.durationMS * 1e-3);
  const yaw = p.sourceYawDeg*Math.PI/180, pitch = p.sourcePitchDeg*Math.PI/180;
  const sourceDirection = [Math.cos(yaw)*Math.cos(pitch), Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch)];
  const initialLongitudinalVelocities = Float64Array.from({length:n}, (_,i) =>
    sourceDirection.reduce((sum,d,a) => sum+d*initial[6*i+3+a],0));
  let count=0, validCount=0, allSpeed=0, capturedSpeed=0;
  let darkP0=0, darkP2=0;
  const centroid=[0,0,0], moments=[0,0,0];
  for (let i=0;i<n;i++) {
    if (darkState[i] === 1) darkP0++;
    if (darkState[i] === 2) darkP2++;
    const speed = Math.hypot(...finalVelocities.subarray(i*3,i*3+3));
    if (alive[i]) { validCount++; allSpeed += speed; }
    if (!retained[i]) continue;
    count++; capturedSpeed += speed;
    for (let a=0;a<3;a++) {
      const value=finalPositions[i*3+a]*1000, delta=value-centroid[a];
      centroid[a] += delta/count; moments[a] += delta*(value-centroid[a]);
    }
  }
  const longitudinalStats = selected => {
    let count=0, mean=0, m2=0;
    initialLongitudinalVelocities.forEach((v,i) => {
      if (selected && !selected[i]) return;
      const delta=v-mean; mean+=delta/++count; m2+=delta*(v-mean);
    });
    return {n:count,meanMS:count?mean:null,stdMS:count?Math.sqrt(Math.max(0,m2/count)):null};
  };
  return { params:p, engine:p.engine, ...output,
    initialLongitudinalVelocities,
    summary:{ retained:count,retainedFraction:count/n,centroidMM:count?centroid:null,
      rmsMM:count?moments.map(v=>Math.sqrt(Math.max(0,v/count))):null,
      meanSpeed:count?capturedSpeed/count:null,allMeanSpeed:validCount?allSpeed/validCount:null,validCount,
      darkP0, darkP2, escaped:n-validCount-darkP0-darkP2,
      initialLongitudinal:longitudinalStats(), retainedInitialLongitudinal:longitudinalStats(retained),
      zeroMM:c.derived.zeroMM,criterion:{radiusMM:3,speedMS:1,holdMS:hold*1000,center:'optical-origin'},
      elapsedMS:performance.now()-started } };
}
