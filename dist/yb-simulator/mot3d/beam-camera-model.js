export const CAMERA_DEFAULTS = Object.freeze({
  positionMM: Object.freeze([0, -50, 0]), targetMM: Object.freeze([0, 0, 0]),
  fovDeg: 26, apertureMM: 6, exposureMS: 1, efficiency: .6, psfSigmaPX: 1, size: 128, band: 'both',
});

export function validateCamera(input = {}) {
  const c = {...CAMERA_DEFAULTS, ...input};
  for (const [vector, label] of [[c.positionMM, '相机位置'], [c.targetMM, '瞄准位置']]) {
    if (!vector || vector.length !== 3 || !Array.from(vector).every(Number.isFinite))
      throw new RangeError(label + '需要三个有限坐标。');
  }
  const distance = Math.hypot(...c.positionMM.map((v, i) => v - c.targetMM[i]));
  if (!Number.isFinite(distance) || distance === 0) throw new RangeError('相机位置与瞄准位置需要保持距离。');
  if (!(Number.isFinite(c.fovDeg) && c.fovDeg > 0 && c.fovDeg < 180)) throw new RangeError('视场角须大于 0° 且小于 180°。');
  if (!(Number.isFinite(c.apertureMM) && c.apertureMM >= 0)) throw new RangeError('入瞳直径须为非负数。');
  if (!(Number.isFinite(c.exposureMS) && c.exposureMS > 0)) throw new RangeError('曝光时间须为正数。');
  if (!(Number.isFinite(c.efficiency) && c.efficiency >= 0 && c.efficiency <= 1)) throw new RangeError('总探测效率须为 0% 至 100%。');
  if (!(Number.isFinite(c.psfSigmaPX) && c.psfSigmaPX >= 0 && c.psfSigmaPX <= 32)) throw new RangeError('点扩散标准差须在 0 至 32 像素之间。');
  if (!(Number.isInteger(c.size) && c.size >= 1 && c.size <= 1024)) throw new RangeError('方形成像网格边长须为 1 至 1024 的整数。');
  if (!Number.isFinite(c.size/(2*Math.tan(c.fovDeg*Math.PI/360)))) throw new RangeError('视场角过小，请增大视场角。');
  if (!['both', '399', '556'].includes(c.band)) throw new RangeError('请选择 399 nm、556 nm 或双色荧光。');
  return c;
}

const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
const unit = v => { const n = Math.hypot(...v); return v.map(x => x/n); };

export function cameraBasis(input = {}) {
  const {positionMM, targetMM} = validateCamera(input);
  const forward = unit(targetMM.map((v,i) => v - positionMM[i]));
  const reference = Math.hypot(forward[0], forward[1]) < 1e-10 ? [0,1,0] : [0,0,1];
  const right = unit(cross(forward, reference));
  return {forward, right, up:cross(right, forward)};
}

const cosineNodes = n => Float64Array.from({length:n}, (_,i) => Math.cos((i+.5)*Math.PI/n));
const farNodes = cosineNodes(4), midNodes = cosineNodes(12), nearNodes = cosineNodes(64);

// 各向同性发射时，镜头收到的比例为圆形入瞳所张立体角除以 4π。
function pupilFraction(x, y, z, radius) {
  const scale = Math.max(Math.abs(x), Math.abs(y), z, radius);
  if (scale > 1e100 || scale < 1e-100) {
    x /= scale; y /= scale; z /= scale; radius /= scale;
  }
  const lateral2 = x*x + y*y;
  if (lateral2 === 0) {
    const hyp = Math.hypot(z, radius);
    return .5 * (radius/hyp) * (radius/(hyp+z));
  }
  const lateral = Math.sqrt(lateral2), distance = Math.sqrt(lateral2 + z*z);
  const radius2 = radius*radius;
  let sum = 0;
  if (distance < 2*radius && lateral < radius) {
    // 原子在入瞳内侧的近场，按原子在入瞳平面上的投影作极坐标积分。
    for (const cosine of nearNodes) {
      const shift = lateral*cosine;
      const reach = Math.sqrt(radius2-lateral2+shift*shift) - shift;
      const hyp = Math.hypot(z, reach);
      sum += (reach/hyp) * (reach/(hyp+z));
    }
    return sum / (2*nearNodes.length);
  }
  // 沿入瞳边缘积分 (n × r)·dr / (|r| (|r| + n·r))，n 指向入瞳中心。
  const nodes = radius < .15*distance ? farNodes : radius < .5*distance ? midNodes : nearNodes;
  for (const cosine of nodes) {
    const displacement = radius*lateral*cosine;
    const length = Math.sqrt(distance*distance + radius2 + 2*displacement);
    sum += 1 / (length * (length + distance + displacement/distance));
  }
  return (radius2 * z/distance) * sum / (2*nodes.length);
}

// 正态分布的累积分布函数，以同一像素左右边界的差得到像素面积积分。
function normalCDF(x) {
  const t = 1 / (1 + .2316419*Math.abs(x));
  const tail = Math.exp(-.5*x*x) / Math.sqrt(2*Math.PI) * t *
    (.319381530+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
  return x < 0 ? tail : 1-tail;
}

const phaseCount = 256;
let cachedPSF;
function pixelPSF(sigma) {
  if (cachedPSF?.sigma === sigma) return cachedPSF;
  const radius = Math.ceil(5*sigma), width = 2*radius+1;
  const phases = sigma >= 8 ? 1 : phaseCount+1;
  const weights = new Float64Array(phases*width);
  for (let i = 0; i < phases && sigma > 0; i++) {
    let sum = 0, previous = normalCDF((-radius-i/phaseCount)/sigma);
    const offset = i*width;
    for (let j = 0; j < width; j++) {
      const next = normalCDF((1-radius+j-i/phaseCount)/sigma);
      weights[offset+j] = next-previous;
      sum += next-previous;
      previous = next;
    }
    for (let j = 0; j < width; j++) weights[offset+j] /= sum;
  }
  cachedPSF = {sigma, radius, width, weights};
  return cachedPSF;
}

// 宽点扩散核在整数位置求值，再用四点三次插值表示亚像素平移。
// 将每个光子贡献先写入带边界的格点，最后只在传感器范围内做可分离的卷积。
function cubicWeights(t, out) {
  out[0]=-t*(t-1)*(t-2)/6; out[1]=(t+1)*(t-1)*(t-2)/2;
  out[2]=-(t+1)*t*(t-2)/2; out[3]=(t+1)*t*(t-1)/6;
}

function depositWide(image, u, v, blue, green) {
  const margin=image.psf.radius+2, width=image.size+2*margin;
  if (!image.grid) {
    image.grid={width,margin,blue:new Float64Array(width*width),green:new Float64Array(width*width),
      xWeights:new Float64Array(4),yWeights:new Float64Array(4)};
  }
  const grid=image.grid, x=Math.floor(u), y=Math.floor(v);
  cubicWeights(u-x,grid.xWeights); cubicWeights(v-y,grid.yWeights);
  for (let j=0; j<4; j++) {
    const start=(y+margin+j-1)*width+x+margin-1;
    const b=blue*grid.yWeights[j], g=green*grid.yWeights[j];
    for (let i=0; i<4; i++) {
      grid.blue[start+i]+=b*grid.xWeights[i]; grid.green[start+i]+=g*grid.xWeights[i];
    }
  }
}

function blurWide(image, color) {
  const {width,margin}=image.grid, {radius,weights}=image.psf, {size}=image;
  const source=image.grid[color], output=image[color], horizontal=new Float64Array(size*width);
  for (let y=0; y<width; y++) {
    for (let x=0; x<width; x++) {
      const value=source[y*width+x];
      if (value === 0) continue;
      const col=x-margin;
      const last=Math.min(size-1,col+radius);
      for (let i=Math.max(0,col-radius); i<=last; i++) horizontal[y*size+i]+=value*weights[i-col+radius];
    }
  }
  for (let y=0; y<width; y++) {
    const row=y-margin, first=Math.max(0,row-radius), last=Math.min(size-1,row+radius);
    for (let x=0; x<size; x++) {
      const value=horizontal[y*size+x];
      if (value === 0) continue;
      for (let j=first; j<=last; j++) output[j*size+x]+=value*weights[j-row+radius];
    }
  }
  for (let i=0; i<output.length; i++) if (output[i]<0) output[i]=0;
}

function deposit(image, u, v, blue, green) {
  const col = Math.floor(u), row = Math.floor(v), {size, psf} = image;
  if (psf.sigma === 0) {
    if (col >= 0 && col < size && row >= 0 && row < size) {
      const index = row*size + col;
      image.blue[index] += blue; image.green[index] += green;
    }
    return;
  }
  if (psf.sigma >= 8) return depositWide(image,u,v,blue,green);
  const {radius, width, weights} = psf;
  const wi = Math.round((u-col)*phaseCount)*width, wj = Math.round((v-row)*phaseCount)*width;
  const left = Math.max(0, col-radius), right = Math.min(size-1, col+radius);
  const bottom = Math.min(size-1, row+radius);
  for (let y = Math.max(0, row-radius); y <= bottom; y++) {
    const wy = weights[wj+y-row+radius];
    const b = wy*blue, g = wy*green;
    for (let x = left; x <= right; x++) {
      const index = y*size+x, wx = weights[wi+x-col+radius];
      image.blue[index] += wx*b; image.green[index] += wx*g;
    }
  }
}

// 对三维线段裁剪，可保留两端都在视场外、曝光中途穿过视场的轨迹。
function clipPlane(interval, atStart, atEnd) {
  if (atStart < 0 && atEnd < 0) return false;
  if (atStart < 0) interval[0] = Math.max(interval[0], atStart/(atStart-atEnd));
  if (atEnd < 0) interval[1] = Math.min(interval[1], atStart/(atStart-atEnd));
  return interval[1] > interval[0];
}

function pixelCrossings(cuts, lo, hi, x, dx, z, dz, image) {
  const project = t => z+t*dz > 0 ? (x+t*dx)/(z+t*dz) : dx/dz;
  const start=image.size/2+image.focal*project(lo), end=image.size/2+image.focal*project(hi);
  const first=Math.max(1,Math.floor(Math.min(start,end))+1);
  const last=Math.min(image.size-1,Math.ceil(Math.max(start,end))-1);
  for (let edge=first; edge<=last; edge++) {
    const slope=(edge-image.size/2)/image.focal;
    const t=(slope*z-x)/(dx-slope*dz);
    if (t>lo && t<hi) cuts.push(t);
  }
}

function recordSegment(image, a, b, begin, end, blue, green) {
  const [x,y,z] = a, [x1,y1,z1] = b, k = image.limit;
  const interval = image.interval;
  interval[0] = begin; interval[1] = end;
  if (!clipPlane(interval,z,z1) || !clipPlane(interval,k*z+x,k*z1+x1) ||
      !clipPlane(interval,k*z-x,k*z1-x1) || !clipPlane(interval,k*z+y,k*z1+y1) ||
      !clipPlane(interval,k*z-y,k*z1-y1)) return;
  const dx=x1-x, dy=y1-y, dz=z1-z, travel=Math.max(Math.abs(dx),Math.abs(dy),Math.abs(dz));
  function integrate(lo, hi) {
    const mid=(lo+hi)/2, zm=z+dz*mid;
    if (!(zm > 0)) return;
    const z0=z+lo*dz, ze=z+hi*dz, focal=image.focal;
    // 透视投影仍为直线，端点距离决定横向取样，深度变化决定立体角取样。
    const span = image.psf.sigma && z0 > 0 && ze > 0 ? focal*(hi-lo) *
      Math.max(Math.abs(dx*z-x*dz), Math.abs(dy*z-y*dz))/(z0*ze) : 0;
    if ((span > .45 || travel*(hi-lo) > .035*(image.pupil+Math.min(z0,ze))) &&
        mid !== lo && mid !== hi) {
      integrate(lo,mid); integrate(mid,hi);
      return;
    }
    const xm=x+dx*mid, ym=y+dy*mid;
    const fraction=(hi-lo)*image.efficiency*pupilFraction(xm,ym,zm,image.pupil);
    deposit(image, image.size/2+focal*xm/zm, image.size/2-focal*ym/zm, blue*fraction, green*fraction);
  }
  const [lo,hi]=interval;
  if (image.psf.sigma !== 0) return integrate(lo,hi);
  // 理想锐利成像时，分段时刻由穿越像素边界的透视方程给出。
  const cuts=image.cuts;
  cuts.length=0;
  pixelCrossings(cuts,lo,hi,x,dx,z,dz,image);
  pixelCrossings(cuts,lo,hi,-y,-dy,z,dz,image);
  cuts.sort((a,b)=>a-b);
  let previous=lo;
  for (const t of cuts) { if (t>previous) integrate(previous,t); previous=t; }
  integrate(previous,hi);
}

function cameraCoordinates(out, frames, index, position, basis) {
  const x=frames[index]*1000-position[0], y=frames[index+1]*1000-position[1], z=frames[index+2]*1000-position[2];
  if (!Number.isFinite(x+y+z)) throw new RangeError('发光轨迹的位置需要三个有限坐标。');
  for (let axis=0; axis<3; axis++) {
    const v = basis[axis];
    out[axis] = x*v[0]+y*v[1]+z*v[2];
  }
}

export function cameraExposure(result, endMS, input = {}) {
  const c=validateCamera(input), {forward,right,up}=cameraBasis(c), basis=[right,up,forward];
  const {n, times, frames, framePhotons, frameGreenPhotons, inactiveTimes} = result;
  if (!Number.isFinite(endMS)) throw new RangeError('曝光结束时刻须为有限数。');
  const samples = n*times.length;
  if (!Number.isInteger(n) || n < 1 || times.length < 2 || frames.length !== samples*3 ||
      framePhotons.length !== samples || (frameGreenPhotons && frameGreenPhotons.length !== samples) ||
      (inactiveTimes && inactiveTimes.length !== n)) throw new RangeError('轨迹与累计荧光帧的尺寸不一致。');
  for (let i=0; i<times.length; i++) {
    if (!Number.isFinite(times[i]) || (i && !(times[i] > times[i-1]))) throw new RangeError('轨迹帧的时间须严格递增。');
  }
  const firstMS=times[0]*1000, lastMS=times[times.length-1]*1000;
  const startMS=Math.min(lastMS,Math.max(firstMS,endMS-c.exposureMS));
  endMS=Math.min(lastMS,Math.max(firstMS,endMS));
  const blue=new Float64Array(c.size*c.size), green=new Float64Array(blue.length), total=new Float64Array(blue.length);
  const psf=pixelPSF(c.psfSigmaPX), focal=(c.size/2)/Math.tan(c.fovDeg*Math.PI/360);
  const image={blue, green, psf, size:c.size, focal, limit:(c.size/2+psf.radius)/focal,
    pupil:c.apertureMM/2, efficiency:c.efficiency, interval:[0,1],cuts:[]};
  const start=startMS/1000, end=endMS/1000, a=[0,0,0], b=[0,0,0], emitted={blue:0,green:0};
  for (let frame=1; frame<times.length && times[frame-1] < end; frame++) {
    const t0=times[frame-1], t1=times[frame], from=Math.max(start,t0);
    if (t1 <= from) continue;
    for (let atom=0; atom<n; atom++) {
      const stop=Math.min(t1,inactiveTimes?.[atom] ?? Infinity), to=Math.min(end,stop);
      if (to <= from) continue;
      const j=frame*n+atom, i=j-n;
      const db=framePhotons[j]-framePhotons[i], dg=frameGreenPhotons ? frameGreenPhotons[j]-frameGreenPhotons[i] : 0;
      if (db === 0 && dg === 0) continue;
      if (!Number.isFinite(db+dg) || db < 0 || dg < 0) throw new RangeError('每条原子的累计荧光计数须为有限非减数列。');
      const brightDuration=stop-t0, begin=(from-t0)/brightDuration, finish=(to-t0)/brightDuration;
      emitted.blue += db*((to-from)/brightDuration); emitted.green += dg*((to-from)/brightDuration);
      if (image.pupil === 0 || image.efficiency === 0) continue;
      cameraCoordinates(a,frames,3*i,c.positionMM,basis);
      cameraCoordinates(b,frames,3*j,c.positionMM,basis);
      recordSegment(image,a,b,begin,finish,db,dg);
    }
  }
  if (image.grid) { blurWide(image,'blue'); blurWide(image,'green'); }
  const signal = c.band === '399' ? blue : c.band === '556' ? green : total;
  const counts = {blue:0, green:0, total:0, signal:0};
  let peak=0;
  for (let i=0; i<total.length; i++) {
    total[i]=blue[i]+green[i]; counts.blue+=blue[i]; counts.green+=green[i];
    peak=Math.max(peak,signal[i]);
  }
  counts.total=counts.blue+counts.green;
  counts.signal=c.band === '399' ? counts.blue : c.band === '556' ? counts.green : counts.total;
  return {size:c.size, startMS,endMS,exposureMS:endMS-startMS, images:{blue,green,total,signal}, counts,peak,emitted};
}
