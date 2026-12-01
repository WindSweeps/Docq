// Single-resonance, impedance-matched, lossless cavity; detunings in kHz.
// PDH beat follows Eric Black, LIGO-T980045, with an explicit mixer sign convention.
export const PDH_DEFAULTS = Object.freeze({ linewidth:200, modulation:10, loFrequency:10, clockPpm:.01, beta:0.3, phase:0, offset:150, kp:0.7, ki:18, delay:4, noise:2, polarity:1, closed:true });
export const PDH_LIMITS = Object.freeze({ linewidth:[20,1000], modulation:[0.02,40], loFrequency:[0.02,40], clockPpm:[-10,10], beta:[0,1.2], phase:[-180,180], offset:[-60000,60000], kp:[0,6], ki:[0,120], delay:[0,100], noise:[0,30] });
// 445 MHz is the SynthNV setting. The frequency-plan diagram uses 420 MHz.
// The document gives DDS voltage but no calibrated EOM modulation indices.
export const YB556_DEFAULTS = Object.freeze({...PDH_DEFAULTS,method:'yb556',
  shiftFrequency:445,shiftBeta:.9,modulation:10,loFrequency:10,clockPpm:0,phase:71,slowEnabled:false,scanHalfSpanKHz:1000});
// 399 and 935 nm use a single laser PZT. Linewidths and modulation indices
// are simulation parameters; the documents give cavity finesse class and DDS voltage.
export const YB399_DEFAULTS = Object.freeze({...PDH_DEFAULTS,method:'yb399',
  shiftFrequency:1012.90,shiftBeta:.9,linewidth:800,clockPpm:0,phase:115,scanHalfSpanKHz:1000});
export const YB935_DEFAULTS = Object.freeze({...PDH_DEFAULTS,method:'yb935',
  shiftFrequency:420,shiftBeta:.9,clockPpm:0,phase:2,scanHalfSpanKHz:1000});
// 935 nm document, p. 6: measured controller settings displayed by Moku.
// This ideal continuous PID response is independent of the simulated PZT plant.
export const YB935_PID_SETTINGS=Object.freeze({
  proportionalDb:-10.7,integralCrossoverHz:4201,derivativeCrossoverHz:97610
});
export function yb935PidResponse(frequencyHz) {
  if (!Number.isFinite(frequencyHz) || frequencyHz<=0)
    throw new RangeError('PID 频响要求正的有限频率（Hz）');
  const {proportionalDb,integralCrossoverHz,derivativeCrossoverHz}=YB935_PID_SETTINGS;
  const quadrature=frequencyHz/derivativeCrossoverHz-integralCrossoverHz/frequencyHz;
  return {
    frequencyHz,
    gainDb:proportionalDb+20*Math.log10(Math.hypot(1,quadrature)),
    phaseDeg:Math.atan(quadrature)*180/Math.PI
  };
}
export const YB556_LIMITS = Object.freeze({shiftFrequency:[350,550],shiftBeta:[0,1.2],scanHalfSpanKHz:[10,800000]});
export const YB399_LIMITS = Object.freeze({shiftFrequency:[800,1400],shiftBeta:[0,1.2],scanHalfSpanKHz:[10,2000000]});
export const YB935_LIMITS = Object.freeze({shiftFrequency:[350,550],shiftBeta:[0,1.2],scanHalfSpanKHz:[10,800000]});
const lockPlans=new Map([
  ['yb399',{defaults:YB399_DEFAULTS,limits:YB399_LIMITS,order:1,cavityTHz:375.76432,atomicTHz:751.52661,harmonic:2,experimentAomMHz:280,filterHz:100000}],
  ['yb556',{defaults:YB556_DEFAULTS,limits:YB556_LIMITS,order:-1,cavityTHz:269.6928,atomicTHz:539.3866,harmonic:2,experimentAomMHz:200,filterHz:100000}],
  ['yb935',{defaults:YB935_DEFAULTS,limits:YB935_LIMITS,order:1,cavityTHz:320.57206,atomicTHz:320.57204,harmonic:1,experimentAomMHz:400,filterHz:103500}]
]);
export const lockSidebandOrder = config => lockPlans.get(config.method)?.order ?? 0;
export function pdhOffsetLimits(config) {
  const range=lockPlans.get(config.method)?.limits.scanHalfSpanKHz;
  return range ? [-range[1],range[1]] : PDH_LIMITS.offset;
}
export const PDH_DT=0.002;
export const ACTUATOR_LIMIT=2000;
export const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));

/** Detuning is measured from the cavity by the selected first-order sideband.
 * Only the optical carrier is sent through the experiment arm and its AOM.
 */
export function lockFrequencies(config, detuningKHz=0) {
  const plan=lockPlans.get(config.method);
  if (!plan) throw new Error('通用模式没有绝对光频参考');
  const {cavityTHz,atomicTHz,order,harmonic,experimentAomMHz}=plan;
  const sidebandTHz = cavityTHz + detuningKHz / 1e9;
  const carrierTHz = sidebandTHz - order * config.shiftFrequency / 1e6;
  const experimentTHz = harmonic * carrierTHz;
  const atomLightTHz = experimentTHz + experimentAomMHz / 1e6;
  // The recorded THz references have MHz precision. Work in integer MHz
  // before adding simulated detunings to avoid subtracting nearly equal THz values.
  const referenceMHz=Math.round(cavityTHz*1e6)*harmonic-Math.round(atomicTHz*1e6);
  const atomDetuningMHz=referenceMHz+experimentAomMHz+harmonic*(detuningKHz/1000-order*config.shiftFrequency);
  return {cavityTHz,sidebandTHz,carrierTHz,experimentTHz,greenTHz:config.method==='yb556'?experimentTHz:null,atomLightTHz,atomicTHz,atomDetuningMHz,harmonic};
}
export const yb556Frequencies=lockFrequencies;

export function validatePDH(input) {
  if(!input||typeof input!=='object')throw new Error('配置必须为 PDH 参数对象');
  const plan=lockPlans.get(input.method);
  if(input.method!==undefined && !plan)throw new Error('不支持的锁频方法');
  // Earlier saves used one oscillator for both paths.
  input={loFrequency:input.modulation,clockPpm:0,...input};
  if(plan && input.scanHalfSpanKHz===undefined)input={...input,scanHalfSpanKHz:plan.defaults.scanHalfSpanKHz};
  const result=plan?{method:input.method}:{};
  const limits=plan?{...PDH_LIMITS,...plan.limits,offset:pdhOffsetLimits(input)}:PDH_LIMITS;
  for(const [key,[min,max]] of Object.entries(limits)) {
    if(typeof input[key]!=='number'||!Number.isFinite(input[key])||input[key]<min||input[key]>max)throw new Error(`${key} 超出范围 ${min}–${max}`);
    result[key]=input[key];
  }
  if(input.polarity!==1&&input.polarity!==-1)throw new Error('反馈极性应为 +1 或 −1');
  if(typeof input.closed!=='boolean')throw new Error('闭环反馈设置无效');
  if(input.method==='yb556') {
    result.slowEnabled=input.slowEnabled===undefined?true:input.slowEnabled;
    if(typeof result.slowEnabled!=='boolean')throw new Error('慢环使能设置无效');
  }
  return {...result,polarity:input.polarity,closed:input.closed};
}

// RF1 defines the frequency reference for the simulation. A positive relative
// clock error increases RF2's actual frequency. Frequencies in the UI are MHz.
export function beatFrequencyHz(config) {
  // In the three documented setups the demodulator PLL tracks Input 2. The separate
  // high-frequency synthesizer offsets the optical sideband, not the mixer LO.
  if(lockPlans.has(config.method))return 0;
  const lo = config.loFrequency ?? config.modulation;
  const beat = (lo - config.modulation) * 1e6 + lo * (config.clockPpm ?? 0);
  return Math.abs(beat) < 1e-8 ? 0 : beat;
}

export function besselJ(order,beta) {
  const n=Math.abs(order);let factorial=1;
  for(let i=2;i<=n;i++)factorial*=i;
  let term=(beta/2)**n/factorial,sum=term;
  for(let k=1;k<40;k++){term*=-(beta*beta/4)/(k*(n+k));sum+=term;if(Math.abs(term)<1e-16)break;}
  return order<0&&n%2?-sum:sum;
}

export function cavityResponse(detuning,linewidth) {
  const x=2*detuning/linewidth,den=1+x*x;
  return {re:x*x/den,im:-x/den,reflection:x*x/den,transmission:1/den};
}
export function preparePDH(config) {
  const plan=lockPlans.get(config.method);
  const shiftModes=plan?Array.from({length:9},(_,i)=>({
    offset:(i-4-plan.order)*config.shiftFrequency*1000,power:besselJ(i-4,config.shiftBeta)**2
  })):null;
  return {gamma:config.linewidth/2,linewidth:config.linewidth,fm:config.modulation*1000,
    phase:(config.phase-(plan?.defaults.phase??0))*Math.PI/180,shiftModes,
    filterHz:plan?.filterHz??FILTER_HZ,carrierOffset:plan?-plan.order*config.shiftFrequency*1000:0,
    orders:Array.from({length:9},(_,i)=>({n:i-4,j:besselJ(i-4,config.beta)}))};
}
function modulationGroup(detuning,prepared) {
  let reflection=0,transmission=0,beatRe=0,beatIm=0,previous=null;
  for(const {n,j} of prepared.orders) {
    const r=cavityResponse(detuning+n*prepared.fm,prepared.linewidth),re=j*r.re,im=j*r.im;
    reflection+=j*j*r.reflection;transmission+=j*j*r.transmission;
    if(previous){beatRe+=previous.re*re+previous.im*im;beatIm+=previous.im*re-previous.re*im;}
    previous={re,im};
  }
  return {i:-2*beatIm,q:2*beatRe,reflection,transmission};
}
export function opticalSignal(detuning,prepared,phase=prepared.phase) {
  let signal;
  if (prepared.shiftModes) {
    // Exp[i beta_s sin(omega_s t) + i beta_p sin(omega_p t)] separates
    // into sideband families m. At the 10 MHz PDH reference, beats between
    // adjacent n within each family survive demodulation. All other beats
    // are far outside the low-pass band for these well-separated RF tones.
    signal={i:0,q:0,reflection:0,transmission:0};
    for (const {offset,power} of prepared.shiftModes) {
      if (power===0) continue;
      const group=modulationGroup(detuning+offset,prepared);
      signal.i+=power*group.i;signal.q+=power*group.q;
      signal.reflection+=power*group.reflection;signal.transmission+=power*group.transmission;
    }
  } else signal=modulationGroup(detuning,prepared);
  const carrier=cavityResponse(detuning+prepared.carrierOffset,prepared.linewidth);
  return {...signal,error:signal.i*Math.cos(phase)+signal.q*Math.sin(phase),carrierTransmission:carrier.transmission};
}
export function discriminatorSlope(prepared,phase=prepared.phase) {
  const h=prepared.linewidth*1e-4;
  return (opticalSignal(h,prepared,phase).error-opticalSignal(-h,prepared,phase).error)/(2*h);
}
export function samplePDH(prepared,span) {
  const points=new Set(Array.from({length:501},(_,i)=>-span+2*span*i/500));
  // Resolve narrow carrier/sideband resonances even in the broad spectral view.
  for(const group of prepared.shiftModes??[{offset:0,power:1}]) {
    for(const {n,j} of prepared.orders) {
      const center=-group.offset-n*prepared.fm;
      if(center+7*prepared.gamma < -span || center-7*prepared.gamma > span || j*j*group.power < 1e-12)continue;
      for(let k=-70;k<=70;k++) {
        const x=center+k/10*prepared.gamma;
        if(x>=-span&&x<=span)points.add(x);
      }
    }
  }
  return [...points].sort((a,b)=>a-b).map(x=>({x,...opticalSignal(x,prepared)}));
}
export function sidebandPowers(beta) {return Array.from({length:9},(_,i)=>({order:i-4,power:besselJ(i-4,beta)**2}));}

function randomNormal(s) {
  function uniform(){s.seed=(Math.imul(1664525,s.seed)+1013904223)>>>0;return(s.seed+1)/4294967297;}
  return Math.sqrt(-2*Math.log(uniform()))*Math.cos(2*Math.PI*uniform());
}
export function createPDHState(config,seed=271828) {
  const prepared=preparePDH(config);
  const state={t:0,detuning:config.offset,actuator:0,command:0,integral:0,filterEndpoint:0,filteredError:0,phaseSlipRad:0,noise:0,stepOffset:0,seed,delayLine:[],hold:0,locked:false,saturated:false,signal:opticalSignal(config.offset,prepared)};
  if (lockPlans.has(config.method)) {
    state.coarseShiftMHz=config.shiftFrequency;
    state.shiftMHz=config.shiftFrequency;
  }
  if (config.method==='yb556') Object.assign(state,{fastActuator:0,slowActuator:0});
  return state;
}
export function coarseOffsetAfterShift(config,state,newShiftMHz) {
  return config.offset + lockSidebandOrder(config)*(newShiftMHz-state.coarseShiftMHz)*1000;
}
export function syncLockShift(state,config,prepared) {
  if (!lockPlans.has(config.method) || config.shiftFrequency===state.shiftMHz) return;
  state.detuning+=lockSidebandOrder(config)*(config.shiftFrequency-state.shiftMHz)*1000;
  state.shiftMHz=config.shiftFrequency;
  state.signal=opticalSignal(state.detuning,prepared);
  state.hold=0; state.locked=false;
}
export const syncYb556Shift=syncLockShift;

const FILTER_HZ = 80;
const FILTER_DECAY = Math.exp(-2 * Math.PI * FILTER_HZ * PDH_DT);
const TRANSIENT_AVERAGE = (1 - FILTER_DECAY) / (2 * Math.PI * FILTER_HZ * PDH_DT);

function demodulateStep(state, prepared, detuning, beatHz) {
  const start = prepared.phase + state.phaseSlipRad;
  const signal = opticalSignal(detuning,prepared,start);
  if (beatHz === 0) {
    // The original DC detector used the endpoint of this exact low-pass step.
    const decay=Math.exp(-2*Math.PI*prepared.filterHz*PDH_DT);
    state.filterEndpoint += (signal.error - state.filterEndpoint) * (1 - decay);
    state.filteredError = state.filterEndpoint;
    return;
  }
  const turn = -2 * Math.PI * beatHz * PDH_DT;
  const end = start + turn;
  // With fixed optical quadratures over dt, the LPF's forced component at
  // phase theta is Re[(I-iQ) H exp(i theta)], H = 1/(1+i f/fc).
  const ratio = -beatHz / FILTER_HZ;
  const gain = 1 / (1 + ratio * ratio);
  const cosine = (signal.i - signal.q * ratio) * gain;
  const sine = (signal.q + signal.i * ratio) * gain;
  const forced = phase => cosine * Math.cos(phase) + sine * Math.sin(phase);
  const transient = state.filterEndpoint - forced(start);
  state.filterEndpoint = forced(end) + transient * FILTER_DECAY;
  // Bin-average the continuous filtered beat before downsampling into the
  // servo. Even a beat at an integer multiple of 1/dt cannot become false DC.
  const halfTurn = turn / 2;
  state.filteredError = forced(start + halfTurn) * Math.sin(halfTurn) / halfTurn
    + transient * TRANSIENT_AVERAGE;
  state.phaseSlipRad = (state.phaseSlipRad + turn) % (2 * Math.PI);
}
export function stepPDH(state,config,prepared,options={}) {
  const dt=PDH_DT;
  state.t+=dt;
  const memory=Math.exp(-dt/.035);
  state.noise=memory*state.noise+config.noise*Math.sqrt(1-memory*memory)*randomNormal(state);
  const plan=lockPlans.get(config.method);
  const fastSlow=config.method==='yb556';
  if(plan)syncLockShift(state,config,prepared);
  const center=plan?coarseOffsetAfterShift(config,state,config.shiftFrequency):config.offset;
  const free=center+state.stepOffset+state.noise;
  const beatHz=beatFrequencyHz(config);
  if(options.scanning) {
    state.actuator=0;state.command=0;state.integral=0;state.delayLine=[];
    if (plan) {
      const span=config.scanHalfSpanKHz??plan.defaults.scanHalfSpanKHz;
      if(fastSlow){state.fastActuator=0;state.slowActuator=0;}
      state.detuning=free+span*(2*((state.t*10)%1)-1);
    } else {
      const span=options.scanSpan||config.linewidth*5;
      const fraction=(state.t/6)%1;
      state.detuning=span*(fraction<.5?-1+4*fraction:3-4*fraction)+state.noise;
    }
    demodulateStep(state,prepared,state.detuning,beatHz);
  }else{
    demodulateStep(state,prepared,free+state.actuator,beatHz);
    state.delayLine.push(state.filteredError);
    if(state.delayLine.length>52)state.delayLine.shift();
    const delayed=state.delayLine[Math.max(0,state.delayLine.length-1-Math.round(config.delay/1000/dt))];
    // Fixed reference detector calibration, not re-normalized with beta or phase.
    const reference=4*besselJ(0,.3)*besselJ(1,.3)*(plan ? besselJ(1,plan.defaults.shiftBeta)**2 : 1);
    const estimatedError=delayed*prepared.gamma/reference;
    if(config.closed) {
      const candidate=clamp(state.integral+config.ki*estimatedError*dt,-ACTUATOR_LIMIT,ACTUATOR_LIMIT);
      const proposed=-config.polarity*(config.kp*estimatedError+candidate);
      if(Math.abs(proposed)<=ACTUATOR_LIMIT||Math.sign(proposed)*(-config.polarity*estimatedError)<=0)state.integral=candidate;
      state.command=clamp(-config.polarity*(config.kp*estimatedError+state.integral),-ACTUATOR_LIMIT,ACTUATOR_LIMIT);
    }else{state.command=0;state.integral=0;}
    if (fastSlow) {
      // Equivalent IR-frequency corrections. A slow integrator on the fast
      // output transfers sustained correction from Out2 AOM to Out1 PZT.
      // Device volts-to-Hz gains and plant dynamics are illustrative.
      state.fastActuator+=(state.command-state.fastActuator)*(1-Math.exp(-dt/.006));
      if(config.closed && config.slowEnabled!==false)
        state.slowActuator=clamp(state.slowActuator+state.fastActuator*dt/.6,-ACTUATOR_LIMIT,ACTUATOR_LIMIT);
      else if(!config.closed && config.slowEnabled!==false) state.slowActuator*=Math.exp(-dt/.6);
      state.actuator=state.fastActuator+state.slowActuator;
    } else state.actuator+=(state.command-state.actuator)*(1-Math.exp(-dt/.02));
    state.detuning=free+state.actuator;
  }
  const phase = prepared.phase + state.phaseSlipRad;
  state.signal=opticalSignal(state.detuning,prepared,phase);
  state.saturated=Math.abs(state.command)>=ACTUATOR_LIMIT*.999;
  const near=beatHz===0&&!options.scanning&&config.closed&&(config.ki>0||config.kp>0)
    &&discriminatorSlope(prepared,phase)*prepared.gamma*config.polarity>.03
    &&Math.abs(state.detuning)<config.linewidth*.05&&!state.saturated;
  state.hold=near?state.hold+dt:0;state.locked=state.hold>=.2;
  return state;
}
export function pdhStatus(state,config,prepared,playing,scanning) {
  if(!playing)return {key:'paused',name:state.t?'已暂停':'待运行',tone:'muted'};
  if(scanning)return {key:'scan',name:'扫频中',tone:'blue'};
  if(!config.closed)return {key:'open',name:'开环运行',tone:'amber'};
  if(config.beta===0 || (prepared.shiftModes && config.shiftBeta===0))return {key:'weak',name:'鉴频信号弱',tone:'amber'};
  if(beatFrequencyHz(config)!==0)return {key:'beat',name:'差频拍频',tone:'amber'};
  const slope=discriminatorSlope(prepared,prepared.phase+state.phaseSlipRad)*prepared.gamma;
  if(Math.abs(slope)<.03)return {key:'weak',name:'鉴频信号弱',tone:'amber'};
  if(slope*config.polarity<0)return {key:'positive',name:'正反馈',tone:'red'};
  if(state.saturated)return {key:'saturated',name:'输出饱和',tone:'red'};
  if(state.locked)return {key:'locked',name:'已锁定',tone:'green'};
  return {key:'capture',name:'捕获中',tone:'amber'};
}
