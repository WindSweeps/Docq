import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PDH_DEFAULTS,PDH_DT,besselJ,cavityResponse,preparePDH,opticalSignal,discriminatorSlope,sidebandPowers,createPDHState,stepPDH,pdhStatus,validatePDH,samplePDH,beatFrequencyHz} from '../dist/pdh-model.js';
const base=()=>({...PDH_DEFAULTS,clockPpm:0,noise:0});
function evolve(config,seconds,state=createPDHState(config),options={}){const p=preparePDH(config);for(let n=0;n<Math.round(seconds/PDH_DT);n++)stepPDH(state,config,p,options);return state;}
test('matched cavity conserves power and uses the declared FWHM',()=>{
  for(const d of [-10000,-100,0,100,10000]){const r=cavityResponse(d,200);assert.ok(Math.abs(r.reflection+r.transmission-1)<1e-12);assert.ok(Math.abs(r.re*r.re+r.im*r.im-r.reflection)<1e-12);}
  assert.equal(cavityResponse(100,200).transmission,.5);assert.equal(cavityResponse(0,200).transmission,1);
});
test('Bessel weights converge and retained sidebands conserve incident power',()=>{
  assert.ok(Math.abs(besselJ(0,0)-1)<1e-14);assert.equal(besselJ(1,0),0);
  assert.ok(Math.abs(besselJ(0,1)-.7651976865579666)<1e-12);
  assert.ok(Math.abs(besselJ(-1,.3)+besselJ(1,.3))<1e-14);
  assert.ok(Math.abs(sidebandPowers(1.2).reduce((s,p)=>s+p.power,0)-1)<1e-6);
});
test('PDH is zero at resonance, odd in detuning, and flips sign at 180 degrees',()=>{
  const p=preparePDH(base()),flipped=preparePDH({...base(),phase:180});
  assert.ok(Math.abs(opticalSignal(0,p).error)<1e-14);
  assert.ok(discriminatorSlope(p)>0);
  for(const d of [10,100,1000]){const a=opticalSignal(d,p).error;assert.ok(Math.abs(a+opticalSignal(-d,p).error)<1e-12);assert.ok(Math.abs(a+opticalSignal(d,flipped).error)<1e-12);}
});
test('without phase modulation there is no error signal or false lock',()=>{
  const c={...base(),beta:0};const p=preparePDH(c);
  for(const d of [-100,0,100])assert.equal(opticalSignal(d,p).error,0);
  const s=evolve(c,2);assert.equal(s.locked,false);assert.equal(pdhStatus(s,c,p,true,false).key,'weak');
});
test('PI catches the carrier and rejects a persistent frequency step',()=>{
  const c=base(),s=evolve(c,3);
  assert.ok(Math.abs(s.detuning)<.1,`residual ${s.detuning}`);assert.ok(s.locked);
  s.stepOffset+=200;evolve(c,3,s);
  assert.ok(Math.abs(s.detuning)<.1,`step residual ${s.detuning}`);assert.ok(s.locked);assert.ok(Math.abs(s.actuator+350)<.1);
});
test('open loop, inverted phase, saturation, and sweep are not reported as locked',()=>{
  const open=evolve({...base(),closed:false},2);assert.equal(open.detuning,150);assert.equal(open.locked,false);
  const c={...base(),phase:180},wrong=evolve(c,3);assert.ok(Math.abs(wrong.detuning)>150);assert.equal(wrong.locked,false);
  const far=evolve({...base(),offset:10000},10);assert.equal(far.locked,false);assert.ok(Math.abs(far.actuator)<=2000);
  const sweep=evolve(base(),4,undefined,{scanning:true,scanSpan:1000});assert.equal(sweep.locked,false);assert.equal(sweep.actuator,0);
});
test('correcting feedback polarity recovers a phase-reversed discriminator',()=>{
  const c={...base(),phase:180,polarity:-1},s=evolve(c,3);assert.ok(Math.abs(s.detuning)<.1);assert.ok(s.locked);
});
test('broad curves retain samples near narrow carrier and sideband resonances',()=>{
  const p=preparePDH({...base(),linewidth:20,modulation:40}),curve=samplePDH(p,52000);
  for(const center of [-40000,0,40000])assert.ok(curve.filter(v=>Math.abs(v.x-center)<=20).length>=40);
});
test('config import rejects invalid physics/control data and preserves valid parameters',()=>{
  assert.deepEqual(validatePDH(PDH_DEFAULTS),PDH_DEFAULTS);
  for(const bad of [{linewidth:0},{modulation:NaN},{beta:8},{delay:-1},{phase:361},{kp:Infinity},{closed:'true'},{polarity:0}])assert.throws(()=>validatePDH({...base(),...bad}));
});

test('independent clock offset and legacy phase-coherent config migration',()=>{
  assert.equal(beatFrequencyHz(PDH_DEFAULTS),.1);
  const {loFrequency,clockPpm,...legacy}=base();
  legacy.modulation=12;
  const migrated=validatePDH(legacy);
  assert.equal(migrated.loFrequency,12);
  assert.equal(beatFrequencyHz(migrated),0);
  assert.throws(()=>validatePDH({...migrated,loFrequency:0}));
  assert.throws(()=>validatePDH({...migrated,clockPpm:NaN}));
});

test('LO detuning rotates I/Q while optical sidebands and transmission stay fixed',()=>{
  const config={...base(),closed:false,loFrequency:10.000001};
  const prepared=preparePDH(config),s=evolve(config,.25),initial=opticalSignal(config.offset,preparePDH(base()));
  assert.ok(Math.abs(s.phaseSlipRad+Math.PI/2)<1e-8);
  assert.ok(Math.abs(s.signal.error+initial.q)<1e-9);
  assert.equal(s.signal.transmission,initial.transmission);
  assert.equal(prepared.fm,10000);
  const equalized={...config,loFrequency:config.modulation};
  const before=s.phaseSlipRad;
  evolve(equalized,.1,s);
  assert.equal(s.phaseSlipRad,before);
  assert.ok(Math.abs(s.signal.error+initial.q)<1e-9);
});

test('80 Hz baseband filter attenuates the beat and rejects coherent sample aliases',()=>{
  const config={...base(),closed:false,loFrequency:10.000080};
  const s=evolve(config,.2),optical=opticalSignal(config.offset,preparePDH(config));
  // At 80 Hz the LPF has magnitude 1/sqrt(2). Check amplitude using a full
  // 80 Hz period count, including the acquisition bin aperture.
  const values=[];
  const prepared=preparePDH(config);
  for(let i=0;i<100;i++){stepPDH(s,config,prepared);values.push(s.filteredError);}
  const rms=Math.sqrt(values.reduce((sum,value)=>sum+value*value,0)/values.length);
  const half=80*Math.PI*PDH_DT;
  const expected=Math.hypot(optical.i,optical.q)/2*Math.sin(half)/half;
  assert.ok(Math.abs(rms-expected)<1e-8);
  const fast={...config,loFrequency:10.0005};
  const aliased=evolve(fast,.2);
  assert.ok(Math.abs(aliased.filteredError)<1e-9);
  // A real carrier sweeping through the detector still produces a filtered
  // signal; scan bypasses only the controller.
  const scan=evolve(base(),.1,undefined,{scanning:true,scanSpan:1000});
  assert.ok(Math.abs(scan.filteredError)>.001);
});

test('a drifting independent LO cannot produce a steady lock at zero detuning',()=>{
  const drifting={...PDH_DEFAULTS,noise:0,offset:0},s=evolve(drifting,1);
  assert.equal(s.locked,false);
  assert.equal(pdhStatus(s,drifting,preparePDH(drifting),true,false).key,'beat');
  const aligned={...drifting,clockPpm:0};
  evolve(aligned,1,s);
  assert.equal(s.locked,true);
  const inverted={...aligned,phase:180};evolve(inverted,.3,s);
  assert.equal(s.locked,false);
});
