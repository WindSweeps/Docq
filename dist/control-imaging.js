import {clamp} from './control-model.js';

export const imagingWidth = 120, imagingHeight = 84, umPerPixel = 4.65;
const maxOD = 1.55;
const palette = [
  [0,11,14,20],[.10,15,29,56],[.24,28,48,99],[.43,39,83,151],
  [.63,55,161,194],[.82,137,226,209],[1,253,239,171]
];

export function odColor(value, residual = false) {
  if (value > maxOD) return [244,63,94];
  if (residual && value < 0) {
    const amount=clamp(-value/maxOD,0,1);
    return [11+185*amount,14+38*amount,20+166*amount];
  }
  const amount=clamp(value/maxOD,0,1);
  const hi=palette.findIndex(stop=>stop[0]>=amount);
  if (hi===0) return palette[0].slice(1);
  const from=palette[hi-1], to=palette[hi], blend=(amount-from[0])/(to[0]-from[0]);
  return from.slice(1).map((c,i)=>c+(to[i+1]-c)*blend);
}

/** @param {import('./control-contracts.js').ShotRecord} record */
export function createAbsorption(record) {
  let randomState = Math.imul(record.id, 2654435761)>>>0;
  const random = () => ((randomState=(Math.imul(randomState,1664525)+1013904223)>>>0)/4294967296);
  const {nodes} = record.sequence, species = record.sequence.species;
  const probe = nodes.probe, trigger = nodes.camera;
  const exposes = probe && trigger && record.probeEnabled !== false && record.cameraEnabled !== false &&
    trigger.resolvedStartUs <= probe.resolvedStartUs && trigger.resolvedStartUs+trigger.durationUs+90 >= probe.resolvedStartUs+probe.durationUs;
  const tof = Math.max(1, ((probe?.resolvedStartUs ?? 0) - (nodes.release?.resolvedStartUs ?? 0))/1000);
  const holdTime = (nodes.cooling?.durationUs ?? 0)/1e6;
  const loading = 1-Math.exp(-holdTime/.9);
  const cx=imagingWidth*.5+(random()-.5)*6, cy=imagingHeight*.49+(random()-.5)*5;
  const sx = 7.7+tof*.34, sy=6.3+tof*.27;
  const amplitude = exposes ? loading*(.95+.18*random())*((probe?.durationUs ?? 0)/20)**.4 * record.attenuation : 0;
  const atom=new Float32Array(imagingHeight*imagingWidth), reference=atom.slice(), dark=atom.slice(), od=atom.slice();
  for (let y=0;y<imagingHeight;y++) {
    for (let x=0;x<imagingWidth;x++) {
      const i=y*imagingWidth+x, r2=((x-cx)/sx)**2+((y-cy)/sy)**2;
      const cloud=amplitude*(.89*Math.exp(-r2*.5)+.24*Math.max(0,1-r2/.81)**1.5);
      const incident=.79+.045*Math.sin(x*.25+y*.12)+.025*Math.cos(y*.2);
      dark[i]=.065+(random()-.5)*.014;
      reference[i]=dark[i]+incident+(random()-.5)*.007;
      atom[i]=dark[i]+incident*Math.exp(-cloud)+(random()-.5)*.012;
      const ratio = (atom[i]-dark[i])/Math.max(.001, reference[i]-dark[i]);
      od[i] = Math.max(0,-Math.log(Math.max(.001,ratio)));
    }
  }
  return {atom,reference,dark,od,tof,species,exposes};
}

function fitAxis(values,center,sigma,law,indices) {
  let best = null;
  for (const shift of [-.5,0,.5]) {
    for (const scale of [.7,.82,.94,1,1.07,1.19,1.34]) {
      for (const core of law==='bimodal' ? [.12,.25,.4,.55,.7] : [0]) {
        const mu=center+shift, width=sigma*scale;
        const basis = values.map((_,i) => {
          const z = (i-mu)/width;
          return (1-core)*Math.exp(-z*z*.5)+core*Math.max(0,1-z*z/.85)**2;
        });
        const denominator=indices.reduce((sum,i)=>sum+basis[i]**2,0);
        const amplitude=indices.reduce((sum,i)=>sum+values[i]*basis[i],0)/Math.max(1e-8,denominator);
        const fit=basis.map(n=>n*amplitude);
        const error=indices.reduce((sum,i)=>sum+(fit[i]-values[i])**2,0);
        if (!best || error<best.error) best={fit,error,mu,width,core};
      }
    }
  }
  const mean=indices.reduce((sum,i)=>sum+values[i],0)/indices.length;
  const variance=indices.reduce((sum,i)=>sum+(values[i]-mean)**2,0);
  return {...best,r2:variance>0?clamp(1-best.error/variance,0,1):0};
}

export function fitAbsorption(frame,law,roi) {
  const xValues = new Float64Array(imagingWidth), yValues=new Float64Array(imagingHeight);
  let counts=0, wx=0, wy=0, wx2=0, wy2=0, peak=0, noise2=0, noiseN=0;
  const x0=roi ? clamp(Math.floor(roi.x),0,imagingWidth-1) : 0;
  const y0=roi ? clamp(Math.floor(roi.y),0,imagingHeight-1) : 0;
  const x1=roi ? clamp(Math.ceil(roi.x+roi.w),x0+1,imagingWidth) : imagingWidth;
  const y1=roi ? clamp(Math.ceil(roi.y+roi.h),y0+1,imagingHeight) : imagingHeight;
  for (let y=0;y<imagingHeight;y++) {
    for (let x=0;x<imagingWidth;x++) {
      const value=frame.od[y*imagingWidth+x];
      if ((x<7 || x>=imagingWidth-7) && (y<7 || y>=imagingHeight-7)) {noise2+=value**2;noiseN++;}
      if (x<x0 || x>=x1 || y<y0 || y>=y1) continue;
      const corrected=Math.max(0,value-.014);
      peak=Math.max(peak,value);
      counts+=corrected; wx+=corrected*x; wy+=corrected*y;
      wx2+=corrected*x*x; wy2+=corrected*y*y;
      xValues[x]+=corrected; yValues[y]+=corrected;
    }
  }
  const cx=counts?wx/counts:(x0+x1-1)/2, cy=counts?wy/counts:(y0+y1-1)/2;
  const sx=counts?Math.sqrt(Math.max(1,wx2/counts-cx**2)):1;
  const sy=counts?Math.sqrt(Math.max(1,wy2/counts-cy**2)):1;
  const indices=(start,end)=>Array.from({length:end-start},(_,i)=>i+start);
  const x=fitAxis(xValues,cx,sx,law,indices(x0,x1)), y=fitAxis(yValues,cy,sy,law,indices(y0,y1));
  const rms=Math.sqrt(noise2/noiseN), r2=(x.r2+y.r2)/2;
  const converged = frame.exposes && peak > .065 && peak/Math.max(.001,rms)>9 && x.r2>.92 && y.r2>.92 &&
    x.width>=2 && y.width>=2 && x.width<imagingWidth/3 && y.width<imagingHeight/3;
  const mass = {'Yb-171':171,'Sr-88':88,'Rb-87':87}[frame.species] * 1.6605390666e-27;
  const wavelength = {'Yb-171':399,'Sr-88':461,'Rb-87':780}[frame.species];
  const sigma0 = 3*(wavelength*1e-9)**2/(2*Math.PI);
  const N = Math.round(counts*(umPerPixel*1e-6)**2/sigma0);
  const temp = width => 1e6*mass*(Math.max(0,width*width-7*7)*(umPerPixel*1e-6)**2)/(1.380649e-23*(frame.tof/1000)**2);
  return {x:{...x,raw:xValues},y:{...y,raw:yValues},peak,N,temperature:[temp(x.width),temp(y.width)],rms,r2,converged};
}

export function paintAbsorption(canvas,frame,mode,reference) {
  const ctx=canvas.getContext('2d');
  const pixels=ctx.createImageData(imagingWidth,imagingHeight);
  for (let i=0;i<imagingWidth*imagingHeight;i++) {
    const raw=frame[mode]?.[i];
    let color;
    if (mode==='od' || mode==='residual') color=odColor(mode==='od'?raw:frame.od[i]-reference.od[i],mode==='residual');
    else {
      const level=clamp(raw*230,0,255);
      color=[level*.91,level*.96,level];
    }
    const j=i*4;
    pixels.data[j]=color[0];pixels.data[j+1]=color[1];pixels.data[j+2]=color[2];pixels.data[j+3]=255;
  }
  ctx.putImageData(pixels,0,0);
}
