import { Matrix4, OrthographicCamera, Plane, Raycaster, Vector3 } from '../anatomy-demo/vendor/three-r160.module.js';
import { OrbitControls } from '../anatomy-demo/vendor/OrbitControls-r160.js';
import { cameraBasis } from './beam-camera-model.js';
import { rayleighRangeMM } from './beam-geometry.js';

const cameraDirections = {
  iso: [0.68, -1, 0.58], xy: [0, -0.00001, 1], xz: [0, -1, 0], yz: [1, 0, 0],
};
const beamLengthMM = 25;
function beamColor(beam, selected) {
  if (beam.powerMW === 0) return '#8493a4';
  if (beam.wavelengthNM === 556) return selected ? '#b2ffcb' : '#8cddb0';
  return selected ? '#99d8ff' : '#8daefc';
}
const axisColors = ['#8bdbeb', '#b8ddb1', '#f6c181'];
const worldAxes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
const cameraColor = '#f2a9d0';

function beamGeometry(beam) {
  const center = new Vector3(...beam.centerMM);
  const direction = new Vector3(...beam.direction).normalize();
  const normal = direction.clone().cross(Math.abs(direction.z) < 0.9 ? worldAxes[2] : worldAxes[1]).normalize();
  const tangent = direction.clone().cross(normal);
  const rayleighMM = rayleighRangeMM(beam.waistMM, beam.wavelengthNM ?? 399);
  const radiusAt = z => beam.waistMM * Math.hypot(1, z / rayleighMM);
  const along = z => center.clone().addScaledVector(direction, z);
  const ringAt = z => {
    const at = along(z), radius = radiusAt(z);
    return Array.from({length: 65}, (_, i) => {
      const angle = i * Math.PI / 32;
      return at.clone().addScaledVector(normal, radius * Math.cos(angle)).addScaledVector(tangent, radius * Math.sin(angle));
    });
  };
  return {
    beam, center, direction, radiusAt, waist: ringAt(0), entrance: ringAt(-beamLengthMM),
    start: along(-beamLengthMM), end: along(beamLengthMM), arrowStart: along(-21), arrowEnd: along(-14),
  };
}

function cameraGeometry(pose) {
  const basis = cameraBasis(pose);
  const right = new Vector3(...basis.right), up = new Vector3(...basis.up);
  const position = new Vector3(...pose.positionMM), target = new Vector3(...pose.targetMM);
  const halfWidth = position.distanceTo(target) * Math.tan(pose.fovDeg * Math.PI / 360);
  const corners = [[-1,-1], [1,-1], [1,1], [-1,1]].map(([x, y]) =>
    target.clone().addScaledVector(right, x * halfWidth).addScaledVector(up, y * halfWidth));
  const radius = pose.apertureMM / 2;
  const lens = Array.from({length: 33}, (_, i) => {
    const angle = 2 * Math.PI * i / 32;
    return position.clone().addScaledVector(right, radius * Math.cos(angle)).addScaledVector(up, radius * Math.sin(angle));
  });
  return {position, target, corners, lens};
}

export function createBeamScene(host, {onSelect, onCameraPlace} = {}) {
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  const navigationLabel = '三维光束、原子轨迹与成像相机。点击箭头或名称选择光束，拖动旋转，滚轮缩放。方向键旋转，加减键缩放，Home 键恢复视角。';
  canvas.setAttribute('aria-label', navigationLabel);
  Object.assign(canvas.style, {display: 'block', position: 'absolute', inset: '0', width: '100%', height: '100%', userSelect: 'none'});
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.append(canvas);
  const ctx = canvas.getContext('2d', {alpha: false});
  const camera = new OrthographicCamera(-35, 35, 35, -35, 0.01, 10000);
  camera.up.set(0, 0, 1);
  camera.position.set(...cameraDirections.iso).setLength(120);
  const controls = new OrbitControls(camera, canvas);
  controls.minZoom = 0.05;
  controls.maxZoom = 80;
  controls.zoomToCursor = false;
  controls.rotateSpeed = 0.85;
  const projection = new Matrix4();
  let geometries = [], selected = -1, result = null, frame = 0, activeView = 'iso';
  let width = 0, height = 0, fitRadius = 38, pixelsPerMM = 1, drawId = 0;
  let hits = [], press = null;
  let imaging = null, placementMode = null;

  function project(x, y, z) {
    const m = projection.elements;
    return [(1 + m[0]*x + m[4]*y + m[8]*z + m[12]) * width / 2,
      (1 - m[1]*x - m[5]*y - m[9]*z - m[13]) * height / 2];
  }
  const screen = p => project(p.x, p.y, p.z);

  function line(a, b) {
    ctx.beginPath();
    ctx.moveTo(...a); ctx.lineTo(...b);
    ctx.stroke();
  }
  function ring(points) {
    ctx.beginPath();
    ctx.moveTo(...screen(points[0]));
    for (let i = 1; i < points.length; i++) ctx.lineTo(...screen(points[i]));
    ctx.stroke();
  }

  function drawGrid() {
    ctx.strokeStyle = '#24384a';
    ctx.lineWidth = 0.8;
    const plane = (a, b) => {
      if (activeView === 'xz') return project(a, 0, b);
      if (activeView === 'yz') return project(0, a, b);
      return project(a, b, activeView === 'iso' ? -12 : 0);
    };
    for (let i = -30; i <= 30; i += 5) {
      ctx.globalAlpha = i % 10 === 0 ? 0.92 : 0.45;
      line(plane(-30, i), plane(30, i));
      line(plane(i, -30), plane(i, 30));
    }
    ctx.globalAlpha = 1;
  }

  function drawCameraField() {
    if (!imaging) return;
    const {position, target, corners, lens} = imaging;
    const apex = screen(position);
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = cameraColor;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.065;
    ctx.beginPath();
    ctx.moveTo(...screen(corners[0]));
    for (const corner of corners.slice(1)) ctx.lineTo(...screen(corner));
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.65; ctx.stroke();
    ctx.globalAlpha = 0.42;
    for (const corner of corners) line(apex, screen(corner));
    ctx.globalAlpha = 0.9;
    ctx.setLineDash([5, 4]); line(apex, screen(target));
    ctx.setLineDash([]); ctx.lineWidth = 1.6; ring(lens);
    ctx.restore();
  }

  function drawCameraMarkers() {
    if (!imaging) return;
    const [x, y] = screen(imaging.position), [tx, ty] = screen(imaging.target);
    ctx.save();
    ctx.lineWidth = 1.6; ctx.strokeStyle = cameraColor; ctx.fillStyle = '#0b1725';
    ctx.beginPath(); ctx.arc(x, y, 4, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tx, ty - 5); ctx.lineTo(tx + 5, ty);
    ctx.lineTo(tx, ty + 5); ctx.lineTo(tx - 5, ty); ctx.closePath(); ctx.stroke();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const label = '相机', labelWidth = ctx.measureText(label).width;
    const labelX = x + 8 + labelWidth < width ? x + 8 : x - 8 - labelWidth;
    ctx.lineWidth = 3; ctx.strokeStyle = '#0b1725'; ctx.strokeText(label, labelX, y);
    ctx.fillStyle = cameraColor; ctx.fillText(label, labelX, y);
    ctx.restore();
  }

  function tube(g, index) {
    const a = screen(g.start), b = screen(g.end), color = beamColor(g.beam, index === selected);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    ctx.fillStyle = ctx.strokeStyle = color;
    if (length > 0.01) {
      const nx = (a[1] - b[1]) / length, ny = (b[0] - a[0]) / length;
      const outline = [];
      for (let j = 0; j <= 8; j++) {
        const f = j / 8, radius = g.radiusAt((f * 2 - 1) * beamLengthMM) * pixelsPerMM;
        const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
        outline.push([[x + nx*radius, y + ny*radius], [x - nx*radius, y - ny*radius]]);
      }
      ctx.beginPath();
      ctx.moveTo(...outline[0][0]);
      for (const point of outline) ctx.lineTo(...point[0]);
      for (const point of outline.slice().reverse()) ctx.lineTo(...point[1]);
      ctx.closePath();
      ctx.globalAlpha = (index === selected ? 0.11 : 0.035) * (g.beam.powerMW === 0 ? 0.25 : 1);
      ctx.fill();
    }
    ctx.lineWidth = index === selected ? 1.5 : 0.9;
    ctx.globalAlpha = index === selected ? 0.55 : 0.27;
    line(a, b); ring(g.entrance);
    ctx.globalAlpha = index === selected ? 1 : 0.47;
    ring(g.waist);
    if (index === selected) {
      const center = screen(g.center);
      ctx.beginPath(); ctx.arc(...center, 3, 0, 2 * Math.PI); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawAtoms() {
    if (!result) return;
    const {n, frames, frameAlive} = result;
    const point = (f, atom) => {
      const offset = (f*n + atom)*3;
      return project(frames[offset]*1000, frames[offset+1]*1000, frames[offset+2]*1000);
    };
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(250,188,107,0.3)';
    const interval = Math.max(1, Math.ceil(frame / 75));
    for (let i = 0; i < n; i += Math.max(1, Math.ceil(n / 40))) {
      ctx.beginPath();
      ctx.moveTo(...point(0, i));
      for (let f = 1; f <= frame; f = Math.min(frame, f + interval)) {
        if (!frameAlive[f*n + i]) break;
        ctx.lineTo(...point(f, i));
        if (f === frame) break;
      }
      ctx.stroke();
    }
    ctx.fillStyle = '#ffcf80'; ctx.beginPath();
    for (let i = 0; i < n; i++) {
      if (!frameAlive[frame*n+i]) continue;
      const [x, y] = point(frame, i);
      if (x < -3 || x > width+3 || y < -3 || y > height+3) continue;
      ctx.moveTo(x + 1.7, y); ctx.arc(x, y, 1.7, 0, 2 * Math.PI);
    }
    ctx.fill();
  }

  function drawMarker(g, index) {
    const p = screen(g.arrowStart), q = screen(g.arrowEnd), a = screen(g.start);
    const dx = q[0]-p[0], dy = q[1]-p[1], length = Math.hypot(dx, dy);
    const nx = length > 0.01 ? dx/length : 1, ny = length > 0.01 ? dy/length : 0;
    const color = beamColor(g.beam, index === selected);
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = index === selected ? 2.5 : 1.5;
    if (length > 4) {
      line(p, q);
      const size = Math.min(9, Math.max(4, length * 0.56));
      ctx.beginPath();
      ctx.moveTo(...q);
      ctx.lineTo(q[0] - size*nx + size*ny*0.5, q[1] - size*ny - size*nx*0.5);
      ctx.lineTo(q[0] - size*nx - size*ny*0.5, q[1] - size*ny + size*nx*0.5);
      ctx.closePath(); ctx.fill();
    } else {
      const toward = g.direction.dot(camera.position.clone().sub(controls.target)) > 0;
      ctx.beginPath(); ctx.arc(...p, 5, 0, Math.PI*2); ctx.stroke();
      if (toward) {
        ctx.beginPath(); ctx.arc(...p, 1.5, 0, Math.PI*2); ctx.fill();
      } else {
        line([p[0]-3,p[1]-3], [p[0]+3,p[1]+3]); line([p[0]+3,p[1]-3], [p[0]-3,p[1]+3]);
      }
    }
    hits.push({index, a: p, b: q});
    if (a[0] < -4 || a[0] > width+4 || a[1] < -4 || a[1] > height+4) return;
    const text = g.beam.label;
    const w = Math.min(width - 8, ctx.measureText(text).width + 12), h = 20;
    const x = Math.max(4, Math.min(width - w - 4, a[0] - nx*8 - (nx >= 0 ? w : 0)));
    let y = Math.max(4, Math.min(height - h - 4, a[1] - ny*8 - h/2));
    for (const offset of [0, -22, 22, -44, 44]) {
      const candidate = y + offset;
      if (candidate < 3 || candidate + h >= height) continue;
      if (!hits.some(hit => hit.box && x < hit.box.x+hit.box.w && x+w > hit.box.x &&
          candidate < hit.box.y+hit.box.h && candidate+h > hit.box.y)) { y = candidate; break; }
    }
    ctx.fillStyle = '#0e2031';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = color; ctx.lineWidth = 1;
    if (index === selected) ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x+6, y+h/2, Math.max(1, w-12));
    hits.push({index, box: {x, y, w, h}});
  }

  function drawScale() {
    const target = Math.min(80, width*0.22) / pixelsPerMM;
    const base = 10 ** Math.floor(Math.log10(target));
    const size = [5,2,1].find(v => v*base <= target) * base;
    const length = size * pixelsPerMM, x = width-16, y = height-16;
    ctx.fillStyle = ctx.strokeStyle = '#bdd0e0'; ctx.lineWidth = 1.2;
    line([x-length,y], [x,y]); line([x-length,y-3], [x-length,y+3]); line([x,y-3], [x,y+3]);
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(`${Number(size.toPrecision(3))} mm`, x-length/2, y-4);
    const origin = project(0, 0, 0), start = [39, height - 37];
    for (let axis = 0; axis < 3; axis++) {
      const end = screen(worldAxes[axis]);
      const dx = (end[0]-origin[0])/pixelsPerMM, dy = (end[1]-origin[1])/pixelsPerMM;
      if (Math.hypot(dx, dy) < 0.1) continue;
      ctx.strokeStyle = ctx.fillStyle = axisColors[axis];
      line(start, [start[0]+20*dx, start[1]+20*dy]);
      ctx.textBaseline = 'middle';
      ctx.fillText('XYZ'[axis], start[0]+28*dx, start[1]+28*dy);
    }
  }

  function draw() {
    drawId = 0;
    if (!width || !height) return;
    camera.updateMatrixWorld();
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    pixelsPerMM = width*camera.zoom/(camera.right-camera.left);
    ctx.fillStyle = '#0b1725'; ctx.fillRect(0, 0, width, height);
    ctx.font = '12px system-ui, sans-serif';
    ctx.lineJoin = ctx.lineCap = 'round';
    hits = [];
    drawGrid();
    geometries.forEach((g, i) => { if (i !== selected) tube(g, i); });
    if (geometries[selected]) tube(geometries[selected], selected);
    drawCameraField();
    const [ox, oy] = project(0, 0, 0);
    ctx.strokeStyle = '#dce6ed'; ctx.lineWidth = 1;
    line([ox-6,oy], [ox-2,oy]); line([ox+2,oy], [ox+6,oy]);
    line([ox,oy-6], [ox,oy-2]); line([ox,oy+2], [ox,oy+6]);
    drawAtoms();
    geometries.forEach(drawMarker);
    drawCameraMarkers();
    drawScale();
  }
  function invalidate() {
    if (!drawId) drawId = requestAnimationFrame(draw);
  }
  function resize() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio, 2);
    if (canvas.width !== Math.round(width*ratio) || canvas.height !== Math.round(height*ratio)) {
      canvas.width = Math.round(width*ratio); canvas.height = Math.round(height*ratio);
    }
    ctx.setTransform(canvas.width/width, 0, 0, canvas.height/height, 0, 0);
    camera.right = fitRadius * Math.max(1, width/height); camera.left = -camera.right;
    camera.top = fitRadius * Math.max(1, height/width); camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    invalidate();
  }
  function setView(view) {
    activeView = view;
    camera.position.set(...cameraDirections[view]).setLength(120);
    controls.target.set(0, 0, 0);
    camera.zoom = 1;
    camera.updateProjectionMatrix(); controls.update(); invalidate();
  }
  function fitScene() {
    const beamExtent = geometries.reduce((radius, g) => Math.max(radius, g.center.length()+beamLengthMM+g.beam.waistMM), 0);
    fitRadius = beamExtent < 38 ? 38 : Math.ceil((beamExtent+4)/10)*10;
    if (imaging) {
      for (const point of [...imaging.lens, ...imaging.corners]) fitRadius = Math.max(fitRadius, point.length() + 4);
    }
    resize();
  }
  function setPlacementMode(mode) {
    if (mode !== null && mode !== 'position' && mode !== 'target') throw new RangeError('请选择相机位置或瞄准点。');
    placementMode = mode;
    press = null;
    controls.enableRotate = !mode;
    canvas.style.cursor = mode ? 'crosshair' : 'grab';
    if (mode) {
      if (activeView === 'iso') activeView = 'xy';
      const distance = camera.position.distanceTo(controls.target);
      camera.position.set(...cameraDirections[activeView]).setLength(distance).add(controls.target);
      controls.update();
    }
    canvas.setAttribute('aria-label', mode ? '在当前视图点击设置' + (mode === 'position' ? '相机位置' : '瞄准点') + '，垂直于平面的坐标保持不变。' : navigationLabel);
    invalidate();
    return activeView;
  }
  function placeCamera(event) {
    if (!imaging) return;
    const box = canvas.getBoundingClientRect();
    const axis = activeView === 'yz' ? 0 : activeView === 'xz' ? 1 : 2;
    const anchor = imaging[placementMode];
    const plane = new Plane().setFromNormalAndCoplanarPoint(worldAxes[axis], anchor);
    const ray = new Raycaster();
    camera.updateMatrixWorld();
    ray.setFromCamera({x: 2 * (event.clientX-box.left) / box.width - 1, y: 1 - 2 * (event.clientY-box.top) / box.height}, camera);
    const point = ray.ray.intersectPlane(plane, new Vector3());
    if (point) {
      point.setComponent(axis, anchor.getComponent(axis));
      onCameraPlace?.(placementMode, point.toArray());
    }
  }
  function targetAt(event) {
    const box = canvas.getBoundingClientRect(), x = event.clientX-box.left, y = event.clientY-box.top;
    let closest = -1, distance = 9;
    for (const hit of hits) {
      if (hit.box) {
        const b = hit.box;
        if (x >= b.x && x <= b.x+b.w && y >= b.y && y <= b.y+b.h) return hit.index;
        continue;
      }
      const dx = hit.b[0]-hit.a[0], dy = hit.b[1]-hit.a[1];
      const t = Math.max(0, Math.min(1, ((x-hit.a[0])*dx + (y-hit.a[1])*dy)/(dx*dx + dy*dy || 1)));
      const d = Math.hypot(x-hit.a[0]-t*dx, y-hit.a[1]-t*dy);
      if (d < distance) { distance = d; closest = hit.index; }
    }
    return closest;
  }
  canvas.addEventListener('pointerdown', event => {
    press = event.button === 0 && event.isPrimary ? [event.clientX, event.clientY] : null;
  });
  canvas.addEventListener('pointermove', event => {
    if (press && Math.hypot(press[0]-event.clientX, press[1]-event.clientY) > 4) press = null;
    canvas.style.cursor = placementMode ? 'crosshair' : event.buttons ? 'grabbing' : targetAt(event) >= 0 ? 'pointer' : 'grab';
  });
  canvas.addEventListener('pointercancel', () => { press = null; });
  canvas.addEventListener('pointerup', event => {
    if (!press) return;
    press = null;
    if (placementMode) { placeCamera(event); return; }
    const index = targetAt(event);
    if (index >= 0) onSelect?.(index);
  });
  canvas.addEventListener('keydown', event => {
    if (event.key === 'Home') setView(activeView);
    else if (['+', '=', '-'].includes(event.key)) {
      camera.zoom = Math.max(controls.minZoom, Math.min(controls.maxZoom, camera.zoom * (event.key === '-' ? 0.8 : 1.25)));
      camera.updateProjectionMatrix();
    } else if (!placementMode && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      const offset = camera.position.clone().sub(controls.target), length = offset.length();
      const yaw = Math.atan2(offset.y, offset.x) + (event.key === 'ArrowLeft' ? -0.1 : event.key === 'ArrowRight' ? 0.1 : 0);
      const elevation = Math.max(-1.57, Math.min(1.57, Math.asin(offset.z/length) + (event.key === 'ArrowUp' ? 0.1 : event.key === 'ArrowDown' ? -0.1 : 0)));
      camera.position.set(Math.cos(elevation)*Math.cos(yaw), Math.cos(elevation)*Math.sin(yaw), Math.sin(elevation)).multiplyScalar(length).add(controls.target);
    } else return;
    event.preventDefault(); controls.update(); invalidate();
  });
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  controls.addEventListener('change', invalidate);
  resize();
  return {
    setBeams(beams, selectedIndex) {
      geometries = beams.map(beamGeometry); selected = selectedIndex;
      fitScene();
    },
    setCameraPose(pose) {
      imaging = pose ? cameraGeometry(pose) : null;
      if (!imaging && placementMode) setPlacementMode(null);
      fitScene();
    },
    setPlacementMode,
    setResult(value) { result = value; frame = value ? value.frameCount - 1 : 0; invalidate(); },
    setFrame(index) { if (result) frame = Math.max(0, Math.min(result.frameCount-1, Math.round(index))); invalidate(); },
    setView,
    dispose() { observer.disconnect(); controls.dispose(); cancelAnimationFrame(drawId); canvas.remove(); },
  };
}
