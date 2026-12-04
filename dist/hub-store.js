export const features = {
  coupling: {name:'光纤耦合强化学习', subtitle:'训练并应用电机调参模型', href:'./coupling.html', glyph:'↗'},
  control: {name:'Docq 控制台', subtitle:'多尺度时序、连续采集与异常回溯', href:'./control.html', glyph:'◈'},
  flir: {name:'FLIR 相机', subtitle:'本地相机与回放', href:'./flir.html', glyph:'▣'},
  sequence: {name:'时序编排', subtitle:'实验阶段与通道时序', href:'./sequence.html', glyph:'▤'},
  debug: {name:'连续调试', subtitle:'Shot 趋势与虚拟成像', href:'./debug.html', glyph:'▦'},
  pdh: {name:'PDH 锁频', subtitle:'光路与闭环响应', href:'./pdh.html', glyph:'∿'},
  mot: {name:'3D MOT 模拟', subtitle:'逐束光场、镱原子捕获、双色时序与荧光成像', href:'./mot.html', glyph:'✧'}
};
const sessionHub = new Map();
export function hubRead(key, fallback) {
  if(sessionHub.has(key)) return sessionHub.get(key);
  try { return JSON.parse(localStorage.getItem('atom-hub.' + key)) ?? fallback; }
  catch { return fallback; }
}
export function hubWrite(key, value) {
  try {localStorage.setItem('atom-hub.' + key, JSON.stringify(value));sessionHub.delete(key);}
  catch {sessionHub.set(key,value);}
}
export function profileKey() { return 'profile.' + encodeURIComponent(hubRead('active','本地账号')) + '.'; }
export function featurePublisher(id) {
  const key = profileKey();
  if(parent===window) hubWrite(key+'focus',id);
  let pending;
  function flush() {
    if (!pending) return;
    hubWrite(key+'snapshot.'+id,pending);
    pending=null;
  }
  window.addEventListener('pagehide',flush);
  return data => {
    pending={...data,at:Date.now()};
    flush();
  };
}
export function stillPlot(selector) {
  const canvas=document.querySelector(selector);
  if (!canvas || !canvas.width || !canvas.height) return null;
  const thumb=document.createElement('canvas');
  thumb.width=Math.min(720,canvas.width);
  thumb.height=Math.round(canvas.height*thumb.width/canvas.width);
  thumb.getContext('2d').drawImage(canvas,0,0,thumb.width,thumb.height);
  return thumb.toDataURL('image/webp',0.8);
}
