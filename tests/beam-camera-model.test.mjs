import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CAMERA_DEFAULTS, cameraBasis, cameraExposure, validateCamera} from '../dist/yb-simulator/mot3d/beam-camera-model.js';
import {createBeamConfig} from '../dist/yb-simulator/mot3d/beam-configs.js';
import {defaultBeams} from '../dist/yb-simulator/mot3d/beam-geometry.js';
import {EMISSION_BRANCHES} from '../dist/yb-simulator/mot3d/beam-branching.js';
import {radiation, sampleBlueBranch, simulate} from '../dist/yb-simulator/mot3d/beam-physics.js';

function close(value, expected, tolerance) {
  assert.ok(Math.abs(value-expected) <= tolerance, value+' 与 '+expected+' 的差值超过 '+tolerance);
}

// 两束对射的平衡光提供荧光，指定相空间样本可以在无反冲条件下得到静止或匀速轨迹。
const beams = [399,556].flatMap(wavelengthNM => [1,-1].map(sign => ({
  ...defaultBeams()[0], wavelengthNM, direction:[0,0,sign], detuningMHz:0, waistMM:100, powerMW:100,
})));
function experiment(states = [0,0,0,0,0,0], params = {}, frameCount = 11) {
  return simulate({beams, n:states.length/6, gravity:false, recoil:false, mainCurrentA:0,
    durationMS:1, dtUS:2, ...params}, {initialStates:states, frameCount});
}
const sum = values => values.reduce((a,b) => a+b, 0);
const countsAtAxis = (distance, radius) => Math.sin(Math.atan(radius/distance)/2)**2;

test('静止原子按两条发射支路及入瞳立体角贡献期望光电子', () => {
  const result = experiment(), {blueRate,greenRate} = radiation([0,0,0],[0,0,0],result.params);
  const emission = {blue:.001*blueRate*EMISSION_BRANCHES.blue399,
    green:.001*(blueRate*EMISSION_BRANCHES.blue556+greenRate*EMISSION_BRANCHES.green556)};
  for (const band of ['399','556','both']) {
    const capture = cameraExposure(result, 1, {band});
    for (const color of ['blue','green']) {
      close(capture.emitted[color], emission[color], emission[color]*1e-7);
      const expected = capture.emitted[color]*countsAtAxis(50,3)*.6;
      close(capture.counts[color], expected, expected*1e-12);
      close(sum(capture.images[color]), expected, expected*1e-12);
    }
    assert.equal(capture.images.signal, capture.images[{'399':'blue','556':'green',both:'total'}[band]]);
    close(sum(capture.images.signal), capture.counts.signal, capture.counts.signal*1e-12);
    assert.equal(capture.peak, Math.max(...capture.images.signal));
  }
  const twice=experiment(new Array(12).fill(0));
  close(cameraExposure(twice,1).counts.total, 2*cameraExposure(result,1).counts.total, 1e-11);
});

test('曝光与保存时钟取交集，极短曝光保留正信号', () => {
  const r=experiment(), whole=cameraExposure(r,1);
  for (const [end, exposure, length] of [[0,1,0],[.17,3,.17],[.173,.003,.003],[1.2,.4,.2],[5,1,0]]) {
    const gate=cameraExposure(r,end,{exposureMS:exposure});
    close(gate.exposureMS,length,2e-16);
    close(gate.counts.total,whole.counts.total*length,whole.counts.total*1e-7);
  }
  const pulse=cameraExposure(r,.2,{exposureMS:1e-10});
  assert.ok(pulse.counts.total>0);
  close(pulse.counts.total/whole.counts.total,1e-10,1e-16);
});

test('失活时刻截断末段积分，暗态前已发光的粒子仍产生信号', () => {
  const blue=defaultBeams().map(beam => ({...beam,detuningMHz:0}));
  const r=experiment(undefined,{beams:blue,seed:2437},2);
  assert.ok(r.darkState[0] > 0);
  const rate=radiation([0,0,0],[0,0,0],r.params).blueRate;
  const deathMS=r.inactiveTimes[0]*1000;
  close(deathMS,1000*sampleBlueBranch(2437,0).photonBudget/rate,1e-10);
  const during=cameraExposure(r,deathMS/2);
  close(during.emitted.blue,rate*deathMS/2000*EMISSION_BRANCHES.blue399,1e-5);
  const after=cameraExposure(r,deathMS+.01,{exposureMS:.005});
  assert.equal(after.emitted.blue,0);
  assert.equal(after.counts.total,0);
  const straddling=cameraExposure(r,deathMS+.01,{exposureMS:.01+deathMS/2});
  close(straddling.counts.total,during.counts.total,1e-12);
});

test('同一时刻的近远原子按透视关系移动，同一圆瞳按物距收光', () => {
  const r=experiment([.002,0,0,0,0,0]), sensor={size:64,psfSigmaPX:0,fovDeg:45,efficiency:1};
  const centerAt = (distance, x) => Math.floor(32 + 32*x/(distance*Math.tan(Math.PI/8)));
  for (const distance of [20,40]) {
    const photo=cameraExposure(r,1,{...sensor,positionMM:[0,-distance,0]});
    const column=centerAt(distance,2);
    assert.equal(photo.images.total[32*64+column],photo.counts.total);
    assert.equal(photo.images.total.filter(v=>v>0).length,1);
  }
  const center=experiment();
  for (const distance of [5,50,100]) {
    const p=cameraExposure(center,1,{...sensor,positionMM:[0,-distance,0]});
    close(p.counts.blue/p.emitted.blue,countsAtAxis(distance,3),1e-14);
  }
});

test('离轴及近场圆形入瞳的收光率与独立的面积积分一致', () => {
  const r=experiment([.003,0,0,0,0,0]);
  for (const [d,a] of [[4,2],[4,3],[3,5]]) {
    const p=cameraExposure(r,1,{positionMM:[0,-d,0],fovDeg:125,apertureMM:2*a,efficiency:1});
    let integral=0;
    const radial=160, angular=240;
    for (let i=0;i<radial;i++) {
      const rho=a*Math.sqrt((i+.5)/radial);
      for (let j=0;j<angular;j++) {
        const phi=2*Math.PI*(j+.5)/angular;
        const length2=d*d+9+rho*rho-6*rho*Math.cos(phi);
        integral+=d/length2**1.5;
      }
    }
    const expected=integral*a*a/(4*radial*angular);
    close(p.counts.blue/p.emitted.blue,expected,expected*7e-6);
  }
});

test('点扩散函数按像素面积积分，画幅边沿截获一半，背面与视场外无信号', () => {
  const r=experiment(), fovDeg=2*Math.atan(.2)*180/Math.PI;
  const settings={size:64,psfSigmaPX:1.5,fovDeg};
  const photo=cameraExposure(r,1,settings);
  let variance=0;
  for (let i=0;i<photo.images.total.length;i++) variance+=photo.images.total[i]*(i%64+.5-32)**2;
  close(variance/photo.counts.total,1.5**2+1/12,2e-4);
  const edge=experiment([.010,0,0,0,0,0]), wide=cameraExposure(edge,1,{...settings,fovDeg:80});
  close(cameraExposure(edge,1,settings).counts.total,wide.counts.total/2,wide.counts.total*3e-6);
  assert.equal(cameraExposure(r,1,{positionMM:[0,-50,0],targetMM:[0,-60,0]}).counts.total,0);
  assert.equal(cameraExposure(r,1,{positionMM:[0,-50,0],targetMM:[100,0,0]}).counts.total,0);
});

test('宽点扩散的离轴亚像素像与画幅外溢出符合独立高斯面积积分', () => {
  const r=experiment([.0093,0,.0021,0,0,0]);
  const camera={fovDeg:2*Math.atan(.20)*180/Math.PI};
  const focal=64/.20, u=64+focal*r.frames[0]*1000/50, v=64-focal*r.frames[2]*1000/50;
  const sharp=cameraExposure(r,1,{...camera,psfSigmaPX:0}).counts.total;
  function integral(low,high,center,sigma) {
    const steps=512, step=(high-low)/steps;
    let sum=0;
    for (let i=0;i<=steps;i++) {
      const x=(low+i*step-center)/sigma;
      sum+=Math.exp(-.5*x*x)*(i===0 || i===steps ? 1 : i%2 ? 4 : 2);
    }
    return sum*step/(3*Math.sqrt(2*Math.PI)*sigma);
  }
  for (const sigma of [8,32]) {
    const p=cameraExposure(r,1,{...camera,psfSigmaPX:sigma});
    const captured=integral(0,128,u,sigma)*integral(0,128,v,sigma);
    assert.ok(captured>.1 && captured<.8);
    close(p.counts.total/sharp,captured,5e-6);
    for (const [col,row] of [[121,51],[120,40],[116,55]]) {
      const expected=integral(col,col+1,u,sigma)*integral(row,row+1,v,sigma);
      close(p.images.total[row*128+col]/sharp,expected,expected*7e-5);
    }
    assert.ok(p.images.total.every(value=>Number.isFinite(value) && value>=0));
  }
});

test('零点扩散时，亚像素轨迹跨越像素边界按驻留时间分配信号', () => {
  const r=experiment([-.00001,0,0,.04,0,0],{},2);
  const image=cameraExposure(r,1,{size:64,psfSigmaPX:0});
  close(image.images.total[32*64+31]/image.counts.total,.25,2e-6);
  close(image.images.total[32*64+32]/image.counts.total,.75,2e-6);
});

test('运动原子两端均在视场外时仍记录穿越轨迹，曝光中途经过相机时只收集前方荧光', () => {
  const transverse=experiment([-.012,0,0,24,0,0],{},2), settings={size:64,psfSigmaPX:0,fovDeg:12};
  const image=cameraExposure(transverse,1,settings);
  assert.ok(image.images.total.slice(32*64,33*64).every(v=>v>0));
  assert.equal(image.images.total.filter(v=>v>0).length,64);
  const left=cameraExposure(transverse,.5,settings), right=cameraExposure(transverse,1,{...settings,exposureMS:.5});
  close(left.counts.total,right.counts.total,1e-6*image.counts.total);
  close(left.counts.total+right.counts.total,image.counts.total,1e-6*image.counts.total);
  const through=experiment([0,-.003,0,0,6,0],{},2), lens={positionMM:[0,0,0],targetMM:[0,1,0],apertureMM:2,efficiency:1};
  assert.equal(cameraExposure(through,.45,lens).counts.total,0);
  const p=cameraExposure(through,1,lens);
  // 对轴向匀速运动积分 (1-z/√(z²+a²))/2，原子从 −3 mm 移到 +3 mm。
  close(p.counts.blue/p.emitted.blue,(3-Math.hypot(3,1)+1)/12,4e-5);
});

test('关闭孔径、零效率和关闭光束均返回黑场；竖直瞄准保持正交基底', () => {
  const lit=experiment(), dark=experiment(undefined,{beams:[]});
  for (const capture of [cameraExposure(lit,1,{apertureMM:0}),cameraExposure(lit,1,{efficiency:0}),cameraExposure(dark,1)]) {
    assert.equal(capture.peak,0);
    assert.equal(capture.counts.total,0);
  }
  for (const z of [-30,30]) {
    const {forward,right,up}=cameraBasis({positionMM:[0,0,z]});
    assert.deepEqual(forward,[0,0,-Math.sign(z)]);
    close(up[1],1,1e-12); close(right[0],Math.sign(z),1e-12);
    assert.ok(cameraExposure(lit,1,{positionMM:[0,0,z]}).counts.total>0);
  }
  for (const value of [{positionMM:[0,0,0]}, {targetMM:[0,NaN,1]}, {fovDeg:180},
    {exposureMS:0}, {efficiency:2}, {psfSigmaPX:-1}, {band:'green'}, {apertureMM:Infinity}]) {
    assert.throws(()=>validateCamera(value),RangeError);
  }
});

test('完整逐束预设的曝光与逐原子末帧增量总和一致', () => {
  for (const [name,retained] of [['angled-slower-green',15],['blue-mot',39]]) {
    const {settings,beams}=createBeamConfig(name), r=simulate({...settings,beams});
    assert.equal(r.summary.retained,retained);
    const last=r.times.length-1, start=last-3;
    const endMS=1000*r.times[last], exposureMS=1000*(r.times[last]-r.times[start]);
    const p=cameraExposure(r,endMS,{...CAMERA_DEFAULTS,exposureMS});
    for (const [color,photons] of [['blue',r.framePhotons],['green',r.frameGreenPhotons]]) {
      let delta=0;
      for (let i=0;i<r.n;i++) delta+=photons[last*r.n+i]-photons[start*r.n+i];
      close(p.emitted[color],delta,1e-8*Math.max(1,delta));
      assert.ok(p.counts[color]>0 && p.counts[color]<p.emitted[color]);
    }
  }
});
