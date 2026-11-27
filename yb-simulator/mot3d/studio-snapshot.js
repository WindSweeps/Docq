const studioOrigin = /^https?:$/.test(location.protocol) ? location.origin : '*';
const embedded = window.name.startsWith('atom-yb-') && parent !== window;
const numericValue = new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:5});
if (embedded) {
  const notifyFocus = () => parent.postMessage({type:'yb-mot-focus'},studioOrigin);
  document.addEventListener('pointerdown',notifyFocus,true);
  document.addEventListener('focusin',notifyFocus,true);
  document.addEventListener('input',notifyFocus,true);
}

export function connectModeLink(anchor, mode) {
  if (!embedded) return;
  anchor.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    parent.postMessage({type:'yb-mot-view',mode},studioOrigin);
  });
}

export function publishResult(snapshot) {
  window.ybMotSnapshot = snapshot;
  window.dispatchEvent(new CustomEvent('yb-mot-result',{detail:snapshot}));
  if (embedded) {
    parent.postMessage({type:'yb-mot-result',snapshot},studioOrigin);
  }
}

export function reading(value, unit = '') {
  if (!Number.isFinite(value)) return '—';
  const label = numericValue.format(value);
  return unit ? label + ' ' + unit : label;
}

export function inputRows(params) {
  return [
    ['冷束纵速 μ / σ', params.sourceSpeed + ' / ' + params.sourceSpread + ' m/s'],
    ['源位置 RMS / 横向温度',params.sourceRadiusMM + ' mm / ' + params.sourceTempMK + ' mK'],
    ['源距离 / 横向偏移 Y、Z',params.sourceDistanceMM + ' mm / ' + [params.sourceOffsetYMM,params.sourceOffsetZMM].join('、') + ' mm'],
    ['冷束偏航 / 俯仰',params.sourceYawDeg + '° / ' + params.sourcePitchDeg + '°'],
    ['四极场主轴',params.mainAxis.toUpperCase()],
    ['补偿线圈电流 X、Y、Z',params.biasCurrentA.join('、') + ' A'],
    ['补偿线圈标定 X、Y、Z',params.biasPerAmp.join('、') + ' G/A'],
    ['重力 / 随机反冲',[params.gravity,params.recoil].map(v=>v?'开':'关').join(' / ')],
    ['随机种子',String(params.seed)]
  ];
}
