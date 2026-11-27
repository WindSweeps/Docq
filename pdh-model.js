// Single-resonance, impedance-matched, lossless cavity; detunings in kHz.
// PDH beat follows Eric Black, LIGO-T980045, with an explicit mixer sign convention.
export const PDH_DEFAULTS = Object.freeze({ linewidth:200, modulation:10, loFrequency:10, clockPpm:.01, beta:0.3, phase:0, offset:150, kp:0.7, ki:18, delay:4, noise:2, polarity:1, closed:true });
export const PDH_LIMITS = Object.freeze({ linewidth:[20,1000], modulation:[0.02,40], loFrequency:[0.02,40], clockPpm:[-10,10], beta:[0,1.2], phase:[-180,180], offset:[-60000,60000], kp:[0,6], ki:[0,120], delay:[0,100], noise:[0,30] });
export const PDH_DT=0.002;
export const ACTUATOR_LIMIT=2000;
export const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));

export function validatePDH(input) {
  if(!input||typeof input!=='object')throw new Error('配置必须为 PDH 参数对象');
  // Earlier saves used one oscillator for both paths.
  input={loFrequency:input.modulation,clockPpm:0,...input};
  const result={};
  for(const [key,[min,max]] of Object.entries(PDH_LIMITS)) {
    if(typeof input[key]!=='number'||!Number.isFinite(input[key])||input[key]<min||input[key]>max)throw new Error(`${key} 超出范围 ${min}–${max}`);
    result[key]=input[key];
  }
  if(input.polarity!==1&&input.polarity!==-1)throw new Error('反馈极性应为 +1 或 −1');
  if(typeof input.closed!=='boolean')throw new Error('闭环反馈设置无效');
  return {...result,polarity:input.polarity,closed:input.closed};
}

// RF1 defines the frequency reference for the simulation. A positive relative
// clock error increases RF2's actual frequency. Frequencies in the UI are MHz.
export function beatFrequencyHz(config) {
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
  return {gamma:config.linewidth/2,linewidth:config.linewidth,fm:config.modulation*1000,phase:config.phase*Math.PI/180,
    orders:Array.from({length:9},(_,i)=>({n:i-4,j:besselJ(i-4,config.beta)}))};
}
export function opticalSignal(detuning,prepared,phase=prepared.phase) {
  let reflection=0,transmission=0,beatRe=0,beatIm=0,previous=null;
  for(const {n,j} of prepared.orders) {
    const r=cavityResponse(detuning+n*prepared.fm,prepared.linewidth),re=j*r.re,im=j*r.im;
    reflection+=j*j*r.reflection;transmission+=j*j*r.transmission;
    if(previous){beatRe+=previous.re*re+previous.im*im;beatIm+=previous.im*re-previous.re*im;}
    previous={re,im};
  }
  const i=-2*beatIm,q=2*beatRe;
  return {error:i*Math.cos(phase)+q*Math.sin(phase),i,q,reflection,transmission,carrierTransmission:cavityResponse(detuning,prepared.linewidth).transmission};
}
export function discriminatorSlope(prepared,phase=prepared.phase) {
  const h=prepared.linewidth*1e-4;
  return (opticalSignal(h,prepared,phase).error-opticalSignal(-h,prepared,phase).error)/(2*h);
}
export function samplePDH(prepared,span) {
  const points=new Set(Array.from({length:501},(_,i)=>-span+2*span*i/500));
  // Resolve narrow carrier/sideband resonances even in the broad spectral view.
  for(let n=-4;n<=4;n++)for(let k=-70;k<=70;k++) {
    const x=n*prepared.fm+k/10*prepared.gamma;
    if(x>=-span&&x<=span)points.add(x);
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
  return {t:0,detuning:config.offset,actuator:0,command:0,integral:0,filterEndpoint:0,filteredError:0,phaseSlipRad:0,noise:0,stepOffset:0,seed,delayLine:[],hold:0,locked:false,saturated:false,signal:opticalSignal(config.offset,prepared)};
}

const FILTER_HZ = 80;
const FILTER_DECAY = Math.exp(-2 * Math.PI * FILTER_HZ * PDH_DT);
const TRANSIENT_AVERAGE = (1 - FILTER_DECAY) / (2 * Math.PI * FILTER_HZ * PDH_DT);

function demodulateStep(state, prepared, detuning, beatHz) {
  const start = prepared.phase + state.phaseSlipRad;
  const signal = opticalSignal(detuning,prepared,start);
  if (beatHz === 0) {
    // The original DC detector used the endpoint of this exact low-pass step.
    state.filterEndpoint += (signal.error - state.filterEndpoint) * (1 - FILTER_DECAY);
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
  const free=config.offset+state.stepOffset+state.noise;
  const beatHz=beatFrequencyHz(config);
  if(options.scanning) {
    state.actuator=0;state.command=0;state.integral=0;state.delayLine=[];
    const span=options.scanSpan||config.linewidth*5;
    const fraction=(state.t/6)%1;
    state.detuning=span*(fraction<.5?-1+4*fraction:3-4*fraction)+state.noise;
    demodulateStep(state,prepared,state.detuning,beatHz);
  }else{
    demodulateStep(state,prepared,free+state.actuator,beatHz);
    state.delayLine.push(state.filteredError);
    if(state.delayLine.length>52)state.delayLine.shift();
    const delayed=state.delayLine[Math.max(0,state.delayLine.length-1-Math.round(config.delay/1000/dt))];
    // Fixed reference detector calibration, not re-normalized with beta or phase.
    const reference=4*besselJ(0,.3)*besselJ(1,.3);
    const estimatedError=delayed*prepared.gamma/reference;
    if(config.closed) {
      const candidate=clamp(state.integral+config.ki*estimatedError*dt,-ACTUATOR_LIMIT,ACTUATOR_LIMIT);
      const proposed=-config.polarity*(config.kp*estimatedError+candidate);
      if(Math.abs(proposed)<=ACTUATOR_LIMIT||Math.sign(proposed)*(-config.polarity*estimatedError)<=0)state.integral=candidate;
      state.command=clamp(-config.polarity*(config.kp*estimatedError+state.integral),-ACTUATOR_LIMIT,ACTUATOR_LIMIT);
    }else{state.command=0;state.integral=0;}
    state.actuator+=(state.command-state.actuator)*(1-Math.exp(-dt/.02));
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
  if(config.beta===0)return {key:'weak',name:'鉴频信号弱',tone:'amber'};
  if(beatFrequencyHz(config)!==0)return {key:'beat',name:'差频拍频',tone:'amber'};
  const slope=discriminatorSlope(prepared,prepared.phase+state.phaseSlipRad)*prepared.gamma;
  if(Math.abs(slope)<.03)return {key:'weak',name:'鉴频信号弱',tone:'amber'};
  if(slope*config.polarity<0)return {key:'positive',name:'正反馈',tone:'red'};
  if(state.saturated)return {key:'saturated',name:'输出饱和',tone:'red'};
  if(state.locked)return {key:'locked',name:'已锁定',tone:'green'};
  return {key:'capture',name:'捕获中',tone:'amber'};
}
