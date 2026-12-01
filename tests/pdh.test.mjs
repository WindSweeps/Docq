import {test} from 'node:test';
import assert from 'node:assert/strict';
import {yb935PidResponse} from '../dist/pdh-model.js';
import {PDH_DEFAULTS,YB399_DEFAULTS,YB556_DEFAULTS,YB935_DEFAULTS,PDH_DT,besselJ,cavityResponse,preparePDH,opticalSignal,discriminatorSlope,sidebandPowers,createPDHState,stepPDH,pdhStatus,validatePDH,samplePDH,beatFrequencyHz,lockFrequencies,coarseOffsetAfterShift,syncLockShift,yb556Frequencies,syncYb556Shift} from '../dist/pdh-model.js';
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

test('556 lock uses the lower 1112 sideband, doubles the carrier, then adds the experiment AOM shift',()=>{
  const c={...YB556_DEFAULTS,shiftFrequency:420};
  const plan=yb556Frequencies(c,0);
  assert.ok(Math.abs(plan.sidebandTHz-269.6928)<1e-12);
  assert.ok(Math.abs(plan.carrierTHz-269.69322)<1e-12);
  assert.ok(Math.abs(plan.greenTHz-539.38644)<1e-12);
  assert.ok(Math.abs(plan.atomLightTHz-539.38664)<1e-12);
  assert.equal(plan.atomDetuningMHz,40);
  const equipment=yb556Frequencies(YB556_DEFAULTS,0);
  assert.equal(equipment.atomDetuningMHz,90);
  assert.equal(yb556Frequencies(c,250).atomDetuningMHz,40.5);
  assert.deepEqual(validatePDH(YB556_DEFAULTS),YB556_DEFAULTS);
  const {slowEnabled,...withoutSlowSwitch}=YB556_DEFAULTS;
  assert.equal(validatePDH(withoutSlowSwitch).slowEnabled,true);
  const {scanHalfSpanKHz,...withoutScanAmplitude}=YB556_DEFAULTS;
  assert.equal(validatePDH(withoutScanAmplitude).scanHalfSpanKHz,1000);
  assert.throws(()=>validatePDH({...c,scanHalfSpanKHz:0}));
  assert.throws(()=>validatePDH({...c,slowEnabled:null}));
  assert.throws(()=>validatePDH({...c,shiftFrequency:NaN}));
  assert.throws(()=>validatePDH({...c,shiftBeta:-.2}));
});

test('556 wide scan resolves the carrier, selected offset sideband and its PDH satellites',()=>{
  const c={...YB556_DEFAULTS,linewidth:20,noise:0},p=preparePDH(c);
  const s=opticalSignal(0,p);
  const mainPower=(besselJ(-1,c.shiftBeta)*besselJ(0,c.beta))**2;
  assert.ok(Math.abs(s.transmission-mainPower)<1e-5);
  assert.ok(Math.abs(s.reflection+s.transmission-1)<1e-6);
  const curve=samplePDH(p,1.3*c.shiftFrequency*1000);
  for(const center of [0,-10000,10000,-445000])assert.ok(curve.filter(point=>Math.abs(point.x-center)<=20).length>=40);
  assert.ok(opticalSignal(-445000,p).transmission>3*s.transmission);
  assert.ok(discriminatorSlope(p)>0);
  assert.ok(discriminatorSlope(preparePDH({...c,phase:71-180}))<0);
  const noShift={...c,shiftBeta:0};
  const state=evolve(noShift,.5);
  assert.equal(state.locked,false);
  assert.equal(pdhStatus(state,noShift,preparePDH(noShift),true,false).key,'weak');
});

test('556 fast AOM captures and slow PZT unloads it; changing the RF offset alone leaves the free optical carrier continuous',()=>{
  const c={...YB556_DEFAULTS,shiftFrequency:420,noise:0,slowEnabled:false};
  const s=evolve(c,.1);
  assert.ok(Math.abs(s.fastActuator)>60);
  assert.equal(s.slowActuator,0);
  evolve(c,1.5,s);
  assert.ok(s.locked && Math.abs(s.fastActuator+150)<.5);
  c.slowEnabled=true;
  evolve(c,4,s);
  assert.ok(s.locked && Math.abs(s.detuning)<.5);
  assert.ok(Math.abs(s.fastActuator)<.5 && Math.abs(s.slowActuator+150)<.5);
  c.slowEnabled=false;
  const heldBias=s.slowActuator;
  evolve(c,.1,s);
  assert.equal(s.slowActuator,heldBias);
  const before=yb556Frequencies(c,s.detuning);
  const newConfig={...c,shiftFrequency:445}, prepared=preparePDH(newConfig);
  syncYb556Shift(s,newConfig,prepared);
  assert.ok(Math.abs(yb556Frequencies(newConfig,s.detuning).carrierTHz-before.carrierTHz)<1e-12);
  assert.ok(Math.abs(s.detuning+25000)<.5 && !s.locked);
  evolve(newConfig,.3,s);
  assert.ok(s.detuning< -20000 && !s.locked);
});

test('556 PZT scan shrinks around the free detuning independently of the plot span, bypassing both loops',()=>{
  const c={...YB556_DEFAULTS,noise:0}, p=preparePDH(c), s=createPDHState(c);
  const opt={scanning:true,scanSpan:575000};
  for(let n=0;n<49;n++)stepPDH(s,c,p,opt);
  assert.ok(Math.abs(s.detuning-c.offset-960)<1e-8);
  c.scanHalfSpanKHz=10;
  for(let n=0;n<2;n++)stepPDH(s,c,p,opt);
  assert.ok(Math.abs(s.detuning-c.offset+9.6)<1e-8);
  opt.scanSpan=1000;
  stepPDH(s,c,p,opt);
  assert.ok(Math.abs(s.detuning-c.offset+9.2)<1e-8);
  assert.equal(s.fastActuator,0);assert.equal(s.slowActuator,0);assert.equal(s.locked,false);
  c.closed=false;
  stepPDH(s,c,p);
  assert.equal(s.detuning,c.offset);
});

test('399 equipment and frequency-table scenarios double the upper-sideband-locked carrier before the +280 MHz AOM; 935 sends the undoubled carrier through +400 MHz',()=>{
  const equipment=lockFrequencies(YB399_DEFAULTS,0);
  assert.ok(Math.abs(equipment.carrierTHz-375.76330710)<1e-12);
  assert.ok(Math.abs(equipment.atomLightTHz-751.52689420)<1e-12);
  assert.ok(Math.abs(equipment.atomDetuningMHz-284.2)<1e-9);
  const table=lockFrequencies({...YB399_DEFAULTS,shiftFrequency:1150},0);
  assert.ok(Math.abs(table.carrierTHz-375.76317)<1e-12);
  assert.equal(table.atomDetuningMHz,10); // the IR and doubled document columns are independently rounded
  const ion=lockFrequencies(YB935_DEFAULTS,0);
  assert.ok(Math.abs(ion.carrierTHz-320.57164)<1e-12);
  assert.ok(Math.abs(ion.atomLightTHz-320.57204)<1e-12);
  assert.equal(ion.atomDetuningMHz,0);
  assert.equal(lockFrequencies(YB935_DEFAULTS,250).atomDetuningMHz,.25);
  assert.ok(Math.abs(lockFrequencies(YB399_DEFAULTS,250).atomDetuningMHz-284.7)<1e-9);
});

test('935 continuous PID response crosses zero phase between its measured I and D crossover frequencies',()=>{
  const mid=yb935PidResponse(Math.sqrt(4201*97610));
  assert.ok(Math.abs(mid.phaseDeg)<1e-12);
  assert.ok(Math.abs(mid.gainDb+10.7)<1e-12);
  const low=yb935PidResponse(4201), high=yb935PidResponse(97610);
  assert.ok(low.phaseDeg < -43 && low.phaseDeg > -45);
  assert.ok(high.phaseDeg > 43 && high.phaseDeg < 45);
  assert.ok(low.gainDb > -8 && low.gainDb < -7.8);
  assert.equal(low.gainDb,high.gainDb);
  assert.throws(()=>yb935PidResponse(0),RangeError);
});

for(const preset of [YB399_DEFAULTS,YB935_DEFAULTS]) {
  test(`${preset.method} captures on its upper sideband, relocks after a disturbance and preserves the optical carrier on RF retune`,()=>{
    assert.deepEqual(validatePDH(preset),preset);
    const c={...preset}, p=preparePDH(c);
    assert.equal(p.filterHz,preset.method==='yb399'?100000:103500);
    const span=c.shiftFrequency*1300, carrierPeak=c.shiftFrequency*1000;
    const spectrum=samplePDH(p,span);
    for(const center of [0,-10000,10000,carrierPeak])assert.ok(spectrum.some(point=>Math.abs(point.x-center)<1e-5));
    assert.ok(opticalSignal(carrierPeak,p).transmission>3*opticalSignal(0,p).transmission);
    const s=evolve(c,2);
    assert.ok(s.locked && Math.abs(s.actuator+c.offset)<10);
    s.stepOffset+=200;
    stepPDH(s,c,p);
    assert.equal(s.locked,false);assert.ok(s.detuning>150);
    evolve(c,2,s);
    assert.ok(s.locked && Math.abs(s.actuator+c.offset+200)<10);
    const previous=lockFrequencies(c,s.detuning);
    const newConfig={...c,shiftFrequency:c.shiftFrequency+25};
    syncLockShift(s,newConfig,preparePDH(newConfig));
    assert.ok(s.detuning>24000 && !s.locked);
    assert.ok(Math.abs(lockFrequencies(newConfig,s.detuning).carrierTHz-previous.carrierTHz)<1e-12);
    newConfig.offset=coarseOffsetAfterShift(c,s,newConfig.shiftFrequency);
    s.coarseShiftMHz=newConfig.shiftFrequency;
    evolve(newConfig,.1,s);
    assert.ok(s.detuning>24000 && !s.locked);
    c.noise=0;
    const scan=evolve(c,.098,createPDHState(c),{scanning:true,scanSpan:span});
    assert.ok(Math.abs(scan.detuning-c.offset-960)<1e-8);
    c.scanHalfSpanKHz=10;
    evolve(c,.004,scan,{scanning:true,scanSpan:span});
    assert.ok(Math.abs(scan.detuning-c.offset+9.6)<1e-8);
  });
}
