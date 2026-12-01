import { mountDock } from './dock.js';
import {inStudioWorkspace} from './dock-child.js';
import {featurePublisher,stillPlot} from './hub-store.js';
import { PDH_DEFAULTS, YB556_DEFAULTS, YB399_DEFAULTS, YB935_DEFAULTS, YB556_LIMITS, YB399_LIMITS, YB935_LIMITS, PDH_LIMITS, PDH_DT, clamp, validatePDH, preparePDH, opticalSignal, discriminatorSlope, samplePDH, sidebandPowers, createPDHState, stepPDH, pdhStatus, beatFrequencyHz, lockFrequencies, pdhOffsetLimits, syncLockShift, lockSidebandOrder, coarseOffsetAfterShift, YB935_PID_SETTINGS, yb935PidResponse } from './pdh-model.js';

const $=(s,scope=document)=>scope.querySelector(s),$$=(s,scope=document)=>[...scope.querySelectorAll(s)];
const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const drawings={
 atom:'<ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-45 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(45 12 12)"/><circle cx="12" cy="12" r="1"/>',
 laser:'<path d="M3 8h8v8H3zM11 12h10m-4-4 4 4-4 4M6 5v3m0 8v3"/>',
 wave:'<path d="M2 12c3-12 7-12 10 0s7 12 10 0"/>',
 cavity:'<path d="M6 4v16M18 4v16M2 12h20M10 7v10m4-10v10"/>',
 turn:'<circle cx="12" cy="12" r="8"/><path d="M5 12h14m-5-4 4 4-4 4M12 12v8"/>',
 detector:'<path d="M7 4v16M7 7l10 5-10 5m10-12v14M3 12h4m10 0h4"/>',
 mixer:'<circle cx="12" cy="12" r="8"/><path d="m8 8 8 8m-8 0 8-8M1 12h3m16 0h3"/>',
 servo:'<path d="M3 19V5l18 7-18 7Zm4-9h4m-4 4h4M8 8v4"/>',
 play:'<path d="m8 4 12 8-12 8Z" fill="currentColor" stroke="none"/>',
 pause:'<path d="M8 5v14M16 5v14" stroke-width="4"/>',
 reset:'<path d="M3 10a9 9 0 1 1 1 7M3 4v6h6"/>',
 chart:'<path d="M3 3v18h18M5 14l4-7 4 10 4-9 4 4"/>',
 download:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 10v7m0-11v1"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 chevron:'<path d="m9 5 7 7-7 7"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 sliders:'<path d="M4 6h16M4 12h16M4 18h16m-9-15v6m6 0v6m-9 0v6"/>',
 pulse:'<path d="M2 16h6V6h5v10h9"/>',
 link:'<path d="M3 8h7v8H3zM14 8h7v8h-7zM10 12h4"/>',
 grid:'<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
 arrow:'<path d="M20 12H4m6-6-6 6 6 6"/>'
};
const icon=name=>`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${drawings[name]||drawings.wave}</svg>`;
const button=(action,name,label,cls='btn')=>`<button class="${cls}" data-action="${action}" aria-label="${label}" title="${label}">${icon(name)}<span>${label}</span></button>`;
const fmt=(x,d=2)=>Number(x.toFixed(d)).toLocaleString('en-US',{maximumFractionDigits:d});
const signed=(x,d=1)=>`${x>0?'+':''}${fmt(x,d)}`;
const STORAGE='atom-studio-pdh-v1';
let config={...PDH_DEFAULTS},storageWarning=false;
try {const saved=localStorage.getItem(STORAGE);if(saved)config=validatePDH(JSON.parse(saved));}catch{storageWarning=true;}
const pdhProfiles={
  yb556:{defaults:YB556_DEFAULTS,limits:YB556_LIMITS,nm:556,seed:'1112',dds:'DDS CH6',drive:'SynthNV',amplitude:'0.04 V',filter:100,aom:100,cavity:'参考腔',sourceNote:'频率图 420 MHz · 设备截图 445 MHz、4.122 dBm。',frequencyNote:'腔频与原子线取自文档舍入值，绝对失谐精度受限。重新粗调并锁定时，420 → 445 MHz 对应实验光增加 50 MHz。',monitor:'反射 PD 离共振约 4 V，调至共振后低于 3.4 V。'},
  yb399:{defaults:YB399_DEFAULTS,limits:YB399_LIMITS,nm:399,seed:'约 798',dds:'DDS CH10',drive:'Windfreak',amplitude:'0.3 V',filter:100,aom:140,cavity:'低精细度腔',sourceNote:'源截图为 1012.90 MHz、1.021 dBm。正文基频差折算为 1150 MHz，可分别载入比较。',frequencyNote:'正文腔频和载波之差为 1150 MHz，设备截图记录 1012.90 MHz。用正文腔频和截图移频推算，锁定时相对 Yb 原子线的名义差为 +284.20 MHz。',monitor:'反射 PD 离共振约 2.2 V，锁定后低于 1.9 V。'},
  yb935:{defaults:YB935_DEFAULTS,limits:YB935_LIMITS,nm:935,seed:'935',dds:'DDS CH7',drive:'WB-SG1 CH2',amplitude:'0.3 V',filter:103.5,aom:200,cavity:'高精细度腔',sourceNote:'WB-SG1 CH2 的移频音为 420 MHz。正一级边带与高精细度参考腔共振。',frequencyNote:'绝对光频采用正文中的 320 THz 频段。频率图将其误标为 370 THz。实验支路双程净移频 +400 MHz。',monitor:'反射 PD 从约 3.4 V 降至 3.2 V 以下。关扫、投入 PZT 后，在独立透射监测通道检查共振峰。'}
};
const pdhPresets={yb556:{...YB556_DEFAULTS,shiftFrequency:420},'yb556-device':YB556_DEFAULTS,yb399:YB399_DEFAULTS,'yb399-table':{...YB399_DEFAULTS,shiftFrequency:1150},yb935:YB935_DEFAULTS};
const profile=()=>pdhProfiles[config.method];
const isYbMode=()=>Boolean(profile());
const dualLoop=()=>config.method==='yb556';
const transmissionMonitor=()=>config.method==='yb935';
const orderLabel=()=>lockSidebandOrder(config)>0?'正一级':'负一级';
const pdhFieldLimits=key=>key==='offset'?pdhOffsetLimits(config):(profile()?.limits[key]||PDH_LIMITS[key]);
const requestedMethod=new URLSearchParams(location.search).get('method');
if(Object.hasOwn(pdhProfiles,requestedMethod)&&config.method!==requestedMethod)config={...pdhPresets[requestedMethod]};
let prepared=preparePDH(config),state=createPDHState(config),playing=false,scanning=false,spectralView='near',preset=Object.keys(PDH_DEFAULTS).every(k=>config[k]===PDH_DEFAULTS[k])?'dual':'custom';
if(isYbMode())preset=Object.entries(pdhPresets).find(([,params])=>Object.entries(params).every(([key,value])=>config[key]===value))?.[0]||'custom';
let frame=null,lastFrame=0,lastDraw=0,remainder=0,steps=0,trace=[],markers=[],curve=[],span=config.linewidth*5,plotGeometry=null,toastTimer=null,saveTimer=null;
let positions={},customLayout=false,benchDrag=null,activeModule='drive';
let latestStatus=pdhStatus(state,config,prepared,playing,scanning);

$('#pdh-app').innerHTML=`
  <header class="topbar">
    <a class="brand" href="./index.html" aria-label="返回实验总览"><svg class="brand-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3">${drawings.atom}</svg><span>Atom Studio</span><small>虚拟实验工作台</small></a>
    <nav class="topnav" aria-label="主导航"><a href="./sequence.html">时序模式</a><a href="./debug.html">调试模式</a><a href="./pdh.html" class="active" aria-current="page">PDH 锁频</a><a href="./mot.html">3D MOT</a></nav>
    <div class="topbar-right"><span class="badge amber"><i class="dot"></i>虚拟实验室</span><button class="icon-btn" data-action="model" aria-label="模型说明" title="模型说明">${icon('info')}</button><span class="avatar">A</span></div>
  </header>
  <section class="pdh-header">
    <div><div class="breadcrumb"><a href="./index.html">实验总览</a>${icon('chevron')}<span>激光与光学</span></div><div class="pdh-title-row"><h1>PDH 锁频实验室</h1><span class="status-pill" id="lock-status" data-tone="muted"><i class="dot"></i>待运行</span></div><p class="pdh-en">Pound–Drever–Hall · 探索从误差信号到闭环锁定的全过程</p></div>
    <div class="pdh-actions"><span id="pdh-layout-tools"></span>${button('controls','sliders','参数','btn pdh-mobile-controls')}${button('export-trace','download','导出曲线','btn ghost optional-action')}${button('reset','reset','复位','btn ghost')}${button('scan','wave','扫频预览')}${button('play','play','开始模拟','btn primary')}</div>
  </section>
  <main id="pdh-dock" aria-label="PDH 工作区">
    <aside id="pdh-parameter-panel" class="pdh-controls" aria-label="PDH 参数面板">${button('controls','sliders','打开参数面板','btn pdh-mobile-controls')}<div id="controls-body"></div></aside>
      <section class="pdh-metrics" aria-label="实时模拟读数">
        <div class="pdh-metric"><div class="metric-caption"><i class="dot" style="color:#a0e7c7"></i><span id="detuning-name">当前频率失谐</span></div><div class="metric-reading"><output id="metric-detuning">+150.0</output><small>kHz</small></div><div class="metric-note" id="detuning-note">Δν = νlaser − νcavity</div></div>
        <div class="pdh-metric"><div class="metric-caption"><i class="dot" style="color:#b6a3e0"></i>解调误差信号</div><div class="metric-reading"><output id="metric-error">0.000</output><small>a.u.</small></div><div class="metric-note">Mixer → LPF</div></div>
        <div class="pdh-metric"><div class="metric-caption"><i class="dot" style="color:#8bb9e8"></i><span id="optical-power-label">腔透射功率</span></div><div class="metric-reading"><output id="metric-transmission">0.0</output><small>%</small></div><div class="metric-note">含边带 / 入射总功率</div><div class="metric-note" id="transmission-monitor" hidden>独立透射 PD <output id="yb-transmission"></output></div></div>
        <div class="pdh-metric"><div class="metric-caption"><i class="dot" style="color:#e5bd80"></i>频率反馈修正</div><div class="metric-reading"><output id="metric-control">0.0</output><small>kHz</small></div><div class="metric-note" id="control-note">虚拟执行器 ±2 MHz</div></div>
      </section>
      <section class="pdh-card" id="pdh-bench-panel">
        <div class="pdh-card-head"><div class="pdh-legend"><span class="legend-item"><i class="legend-line" style="--trace:#e5a38f"></i>光信号</span><span class="legend-item"><i class="legend-line dashed" style="--trace:#88b7ec"></i>驱动 / 探测</span><span class="legend-item"><i class="legend-line dashed" style="--trace:#e9bd71"></i>本振</span><span class="legend-item"><i class="legend-line dashed" style="--trace:#8dd9b3"></i>反馈</span></div><button class="icon-btn" data-action="layout" aria-label="复位模块布局" title="复位模块布局">${icon('grid')}</button></div>
        <div class="bench-scroll"><div class="pdh-bench" id="pdh-bench" aria-label="可拖动的虚拟 PDH 光路"><svg class="bench-wires" id="bench-wires" aria-hidden="true"></svg><div class="bench-top-note">拖动模块调整布局 · 点击模块定位参数</div><div id="bench-nodes"></div></div></div>
        <div class="rf-readouts">
          <div><strong id="rf-path-label">RF1 → EOM</strong><output id="rf-sidebands"></output></div>
          <div><strong id="lo-path-label">RF2 → 混频器 LO</strong><output id="rf-beat"></output></div>
        </div>
        <section class="yb-frequency-chain" id="yb-frequency-chain" aria-label="556 nm 频率账本" hidden>
          <div><span id="seed-name">1112 nm 基频载波</span><output id="yb-seed"></output></div>
          <div><span id="shg-name">556 nm 倍频输出</span><output id="yb-shg"></output></div>
          <div><span>实验光 · AOM 双程后</span><output id="yb-atoms"></output></div>
          <div><span id="atom-reference-name">相对取整原子线 · 名义差</span><output id="yb-atomic-delta"></output></div>
          <p id="frequency-note"></p>
        </section>
        <div class="bench-footer"><span id="bench-selection">RF1 驱动源 · 点击模块可设置 EOM 的射频驱动频率</span><button class="btn ghost" data-action="step">${icon('pulse')}注入扰动 +200 kHz</button></div>
      </section>
        <article class="pdh-card"><div class="pdh-card-head"><div class="plot-controls" aria-label="频率显示范围"><button data-view="near" class="active" aria-pressed="true">共振附近</button><button data-view="wide" aria-pressed="false">载波与边带</button></div></div><div class="plot-legend"><span class="legend-item"><i class="legend-line" style="--trace:#a0e7c7"></i>瞬时误差（低通前）/ a.u.</span><span class="legend-item"><i class="legend-line" style="--trace:#8bb9e8"></i><span id="optical-power-legend">透射 / %</span></span><span class="legend-item" id="trans-legend" hidden><i class="legend-line" style="--trace:#c9a6df"></i>独立透射 PD / %</span></div><div class="plot-wrap"><canvas id="frequency-plot" role="img" aria-label="PDH 误差与腔透射随频率失谐变化，点击可设置自由失谐"></canvas><div class="plot-tooltip" id="frequency-tooltip"></div></div><div class="plot-foot"><span>点击曲线设置自由失谐</span><output id="slope-value">斜率 —</output></div></article>
        <article class="pdh-card"><div class="pdh-card-head"><span class="subtle mono" id="clock-label">t = 0.00 s</span></div><div class="plot-legend"><span class="legend-item"><i class="legend-line" style="--trace:#a0e7c7"></i>残余失谐</span><span class="legend-item"><i class="legend-line" style="--trace:#e5bd80"></i><span id="correction-legend">反馈修正</span></span><span class="legend-item" id="slow-legend" hidden><i class="legend-line" style="--trace:#b6a3e0"></i>慢 PZT</span><span class="subtle">kHz</span></div><div class="plot-wrap"><canvas id="time-plot" role="img" aria-label="最近 8 秒的模拟残余失谐与反馈修正"></canvas></div><div class="plot-foot"><span>最近 8 s · 示意时间</span><output id="rms-value">失谐 RMS —</output></div></article>
      <div class="pdh-diagnostics" id="diagnostics" role="status" aria-live="polite"></div>
  </main>
  <footer class="pdh-footer"><span class="row"><i class="dot" style="color:#9ac7ac"></i>纯前端 · 全部信号来自虚拟模型</span><span class="optional" id="save-label">参数保存在本浏览器</span><a href="./sequence.html">← 返回实验编排</a></footer>`;

const parameterPane = $('#pdh-parameter-panel');
const parameterFields = $('#controls-body');
const pdhDialog = $('#pdh-modal');
const pdhDock = mountDock({
  root: $('#pdh-dock'),
  key: 'pdh',
  resetHost: $('#pdh-layout-tools'),
  panels: [
    {id:'parameters', title:'实验参数', element:parameterPane},
    {id:'readings', title:'实时读数', element:$('.pdh-metrics')},
    {id:'optics', title:'光路与反馈链', element:$('#pdh-bench-panel')},
    {id:'frequency', title:'PDH 鉴频曲线', element:$('#frequency-plot').closest('article')},
    {id:'time', title:'锁定时域', element:$('#time-plot').closest('article')},
    {id:'diagnostics', title:'锁定状态说明', element:$('#diagnostics')}
  ],
  layout: {
    axis:'row', sizes:[23,77],
    children:['parameters',{
      axis:'column', sizes:[13,47,30,10],
      children:['readings','optics',{axis:'row',sizes:[1,1],children:['frequency','time']},'diagnostics']
    }]
  }
});

const fieldInfo={
  offset:{name:'激光自由失谐',unit:'kHz',step:1,tip:'开环频率偏置；闭环会叠加执行器修正'},
  linewidth:{name:'腔线宽 FWHM',unit:'kHz',step:10},
  modulation:{name:'RF1 驱动频率',unit:'MHz',step:.000001},
  beta:{name:'相位调制深度 β',unit:'rad',step:.01},
  loFrequency:{name:'RF2 本振设定频率',unit:'MHz',step:.000001},
  clockPpm:{name:'RF2 相对钟差',unit:'ppm',step:.001},
  phase:{name:'解调相位偏置',unit:'°',step:1},
  kp:{name:'比例增益 Kp',unit:'',step:.05},
  ki:{name:'积分增益 Ki',unit:'s⁻¹',step:1},
  delay:{name:'反馈延迟',unit:'ms',step:1},
  noise:{name:'频率噪声 RMS',unit:'kHz',step:.5}
};
const ybFieldInfo={
  shiftFrequency:{name:'SynthNV 移频音',unit:'MHz',step:.01},
  shiftBeta:{name:'移频调制深度 β',unit:'rad',step:.01},
  scanHalfSpanKHz:{name:'10 Hz 锯齿扫描半幅',unit:'kHz',step:1},
  modulation:{name:'DDS CH6 调制音',unit:'MHz',step:.000001},
  beta:{name:'PDH 调制深度 β',unit:'rad',step:.01},
  phase:{name:'Moku 解调相位',unit:'°',step:1},
  offset:{name:'负一级边带自由失谐',unit:'kHz',step:1},
  kp:{name:'快环比例增益 Kp',unit:'',step:.05},
  ki:{name:'快环积分增益 Ki',unit:'s⁻¹',step:1}
};
let pidProbeHz=YB935_PID_SETTINGS.integralCrossoverHz;
const pidProbeX=hz=>29+59*(Math.log10(hz)-2);
const pidGainY=db=>95-1.4*(db+20);
const pidPhaseY=deg=>53-deg*42/90;
function pidProbePanel(){
  const gain=[],phase=[];
  for(let i=0;i<=120;i++){
    const hz=10**(2+i/30),response=yb935PidResponse(hz),x=pidProbeX(hz).toFixed(2);
    gain.push(x+','+pidGainY(response.gainDb).toFixed(2));
    phase.push(x+','+pidPhaseY(response.phaseDeg).toFixed(2));
  }
  return `<section class="control-group pid-probe"><h2 class="control-group-title">935 nm · 现场 PID 频响</h2>
    <p class="pdh-control-note">按 11 月 26 日启用的 P、I、D 参数计算理想并联响应。毫秒级锁定时域图使用独立的 PI 模型。</p>
    <svg id="pid-bode" viewBox="0 0 298 118" role="img" aria-label="现场 PID 参数推算的增益和相位频率响应，横轴为 100 Hz 至 1 MHz 的对数刻度">
      <g class="pid-grid"><path d="M29 11H265M29 53H265M29 95H265"/>${[29,88,147,206,265].map(x=>`<path d="M${x} 11V95"/>`).join('')}</g>
      <g class="pid-axis"><text x="2" y="14">40</text><text x="2" y="56">10</text><text x="0" y="98">−20</text><text x="268" y="14">90°</text><text x="268" y="56">0°</text><text x="268" y="98">−90°</text><text x="21" y="113">100 Hz</text><text x="130" y="113">10 kHz</text><text x="245" y="113">1 MHz</text></g>
      <polyline class="pid-line gain" points="${gain.join(' ')}"/><polyline class="pid-line phase" points="${phase.join(' ')}"/>
      <g id="pid-cursor"><line x1="0" x2="0" y1="11" y2="95"/><circle class="gain" r="3"/><circle class="phase" r="3"/></g>
    </svg>
    <div class="pdh-field-top"><label for="pid-probe-hz">探针频率 / Hz</label><input id="pid-probe-hz" class="pdh-value-input" type="number" min="100" max="1000000" step="any" value="${pidProbeHz}"></div>
    <input id="pid-probe-range" type="range" min="2" max="6" step=".001" value="${Math.log10(pidProbeHz)}" aria-label="在对数频率轴上移动探针">
    <div class="pid-probe-readings"><output id="pid-response-gain"></output><output id="pid-response-phase"></output></div>
    <div class="pid-crossovers"><button class="btn ghost" data-pid-frequency="${YB935_PID_SETTINGS.integralCrossoverHz}">I · 4.201 kHz</button><button class="btn ghost" data-pid-frequency="${YB935_PID_SETTINGS.derivativeCrossoverHz}">D · 97.61 kHz</button></div></section>`;
}
function updatePidProbe(hz){
  const {gainDb,phaseDeg}=yb935PidResponse(hz);pidProbeHz=hz;
  $('#pid-probe-hz').value=hz;$('#pid-probe-range').value=Math.log10(hz);
  $('#pid-probe-range').setAttribute('aria-valuetext',fmt(hz,1)+' Hz');
  $('#pid-cursor').setAttribute('transform',`translate(${pidProbeX(hz)} 0)`);
  $('#pid-cursor .gain').setAttribute('cy',pidGainY(gainDb));$('#pid-cursor .phase').setAttribute('cy',pidPhaseY(phaseDeg));
  $('#pid-response-gain').textContent='增益 '+signed(gainDb,2)+' dB';$('#pid-response-phase').textContent='相位 '+signed(phaseDeg,2)+'°';
}
function ybRadioControls(){
  const p=profile();
  return `<p class="yb-source-note">载入预设时粗调 ${p.seed} nm 载波，使${orderLabel()}移频边带靠近腔模。直接调移频源会移动该边带。</p>
    <section class="control-group"><h2 class="control-group-title">双音 EOM · ${p.drive} 移频</h2>${control('shiftFrequency')}${control('shiftBeta')}<p class="pdh-control-note">${p.sourceNote}</p></section>
    <section class="control-group"><h2 class="control-group-title">双音 EOM · ${p.dds} 调制</h2>${control('modulation')}${control('beta')}<p class="pdh-control-note">记录 10 MHz、${p.amplitude}。两路射频合束后驱动 EOM，β 为模型中的光相位摆幅。</p></section>
    <section class="control-group"><h2 class="control-group-title">Moku · 外部参考解调</h2>${control('phase')}<p class="pdh-control-note">Input 1 接反射 PD，Input 2 经 PLL 和移相送入 LO。模型取参考与调制同频，以截图 ${p.defaults.phase}° 标定正向鉴频相位。低通 ${p.filter} kHz。</p></section>`;
}
function pdhFieldInfo(key){
  const p=profile();
  if(!p)return fieldInfo[key];
  const names={shiftFrequency:p.drive+' 移频音',modulation:p.dds+' 调制音',offset:orderLabel()+'边带自由失谐',kp:(dualLoop()?'快环':'PZT')+' 比例增益 Kp',ki:(dualLoop()?'快环':'PZT')+' 积分增益 Ki'};
  const f=ybFieldInfo[key]||fieldInfo[key];
  return names[key]?{...f,name:names[key]}:f;
}
function control(key) {
  const f=pdhFieldInfo(key),[min,max]=pdhFieldLimits(key),sliderMin=key==='offset'?Math.max(-span,min):min,sliderMax=key==='offset'?Math.min(span,max):max;
  return `<div class="pdh-field" data-field-wrap="${key}"><div class="pdh-field-top"><label class="pdh-field-name" for="field-${key}" title="${f.tip||f.name}">${f.name}<span class="pdh-field-unit">${f.unit?' / '+f.unit:''}</span></label><input class="pdh-value-input" id="field-${key}" data-key="${key}" type="number" min="${min}" max="${max}" step="${f.step}" value="${config[key]}" aria-label="${f.name}"></div><input type="range" data-key="${key}" min="${sliderMin}" max="${sliderMax}" step="${f.step}" value="${clamp(config[key],sliderMin,sliderMax)}" aria-label="滑动调节${f.name}"><div class="pdh-field-foot"><span>${fmt(sliderMin)}</span><span>${fmt(sliderMax)}</span></div></div>`;
}
function renderControls() {
  const slowSwitch=dualLoop()?`<div class="pdh-feedback-switch"><label>投入慢环 PZT<input id="slow-toggle" class="switch" type="checkbox" ${config.slowEnabled?'checked':''} ${!config.closed||scanning?'disabled':''} aria-label="投入慢环 PZT"></label><small>先使快 AOM 捕获，再投入慢 PZT 卸载。暂停慢环会保持已有偏置。</small></div>`:'';
  const loopName=isYbMode()?(dualLoop()?'启用快环 AOM':'启用 PZT 反馈'):'启用 PI 反馈';
  const rf=isYbMode()?ybRadioControls():`<section class="control-group"><h2 class="control-group-title">RF1 · EOM 驱动</h2>${control('modulation')}${control('beta')}<p class="pdh-control-note">β 是光相位摆动的峰值。RF1 频率决定边带间距，驱动电压幅度决定 β。</p></section>
    <section class="control-group"><h2 class="control-group-title">RF2 · 混频本振</h2>${['loFrequency','clockPpm','phase'].map(control).join('')}<p class="pdh-control-note">两台源各用自己的时钟。相对钟差折算到 RF2 输出，差频使解调相位持续转动。</p></section>`;
  $('#controls-body').innerHTML=`<label class="field"><span class="field-label">实验场景</span><select id="preset" aria-label="实验场景"><optgroup label="Yb 原子 · 冷却光"><option value="yb399">399 nm · 设备 1012.90 MHz</option><option value="yb399-table">399 nm · 频率表 1150 MHz</option><option value="yb556">556 nm 侧带锁定 · 频率图 420 MHz</option><option value="yb556-device">556 nm 侧带锁定 · 设备 445 MHz</option></optgroup><optgroup label="¹⁷⁴Yb⁺ · 再泵浦光"><option value="yb935">935 nm · WB-SG1 420 MHz</option></optgroup><optgroup label="通用 PDH"><option value="dual">双独立时钟</option><option value="standard">等频锁定（相对钟差为零）</option><option value="reverse">解调相位反转</option><option value="delay">高增益与延迟</option><option value="nomod">关闭相位调制</option></optgroup><option value="custom" disabled>${isYbMode()?profile().nm+' nm · 自定义参数':'自定义参数'}</option></select></label>
    ${rf}
    <section class="control-group"><h2 class="control-group-title">激光与参考腔</h2>${control('offset')}${control('linewidth')}${isYbMode()?control('scanHalfSpanKHz')+'<button class="btn ghost" data-action="narrow-scan">扫描半幅减半</button><p class="pdh-control-note">围绕自由失谐扫描 ±半幅。缩小半幅可观察反射谷底，切换频谱视图保留扫描范围。</p>':''}</section>
    <section class="control-group"><h2 class="control-group-title">${dualLoop()?'快环 AOM / 慢环 PZT':isYbMode()?'单路 PZT 锁定':'闭环反馈'}</h2><div class="pdh-feedback-switch"><label>${loopName}<input id="loop-toggle" class="switch" type="checkbox" ${config.closed?'checked':''} ${scanning?'disabled':''} aria-label="${loopName}"></label><small>${scanning?'扫频期间暂时旁路反馈':dualLoop()?'误差驱动快 AOM，慢 PZT 积分快环输出':transmissionMonitor()?'模型以单路 PI 近似仪器 PID；现场 P、I、D 三项均启用。':isYbMode()?'解调误差驱动激光 PZT':'80 Hz 检测低通 · 20 ms 执行器'}</small></div>${slowSwitch}${['kp','ki','delay'].map(control).join('')}<label class="field"><span class="field-label">反馈极性</span><select id="polarity" aria-label="反馈极性"><option value="1">负向校正（默认）</option><option value="-1">反转校正方向</option></select></label></section>
    ${transmissionMonitor()?pidProbePanel():''}
    <section class="control-group"><h2 class="control-group-title">外部扰动</h2>${control('noise')}<p class="pdh-control-note">噪声为相关时间 35 ms 的虚拟频率噪声。可注入阶跃，观察反馈恢复。</p></section>
    <div class="pdh-controls-bottom">${button('export-config','download','导出配置','btn ghost')}${button('import-config','sliders','导入配置','btn ghost')}</div><p class="pdh-control-note">模型与时间尺度用于交互演示。<button data-action="model" style="color:var(--mint);padding:0">查看模型说明 ↗</button></p>`;
  $('#preset').value=preset;$('#polarity').value=String(config.polarity);
  if(transmissionMonitor())updatePidProbe(pidProbeHz);
}

const standardModules={
  laser:{name:'激光器',icon:'laser',color:'#e5a38f',field:'offset',description:'设置自由运行频率，接收 PI 反馈修正'},
  eom:{name:'EOM',icon:'wave',color:'#c2a9e7',field:'beta',description:'相位调制生成载波与频率边带'},
  splitter:{name:'光环行器',icon:'turn',color:'#e5a38f',field:null,description:'将腔反射光导向虚拟光电探测器'},
  cavity:{name:'参考腔',icon:'cavity',color:'#8bb9e8',field:'linewidth',description:'单共振、阻抗匹配、无损腔'},
  servo:{name:'PI 伺服',icon:'servo',color:'#a0e7c7',field:'kp',description:'将误差信号反馈到虚拟激光器'},
  drive:{name:'RF1 驱动源',icon:'wave',color:'#8bb9e8',field:'modulation',description:'驱动 EOM；一阶边带与载波的间距等于 RF1 频率'},
  lo:{name:'RF2 本振源',icon:'wave',color:'#e5bd80',field:'loFrequency',description:'独立时钟驱动混频器 LO 口，与探测器的 RF1 拍频信号混频'},
  mixer:{name:'混频解调',icon:'mixer',color:'#b7a2e6',field:'phase',description:'选择解调相位，低通提取误差信号'},
  detector:{name:'光电探测器',icon:'detector',color:'#8bb9e8',field:'noise',description:'测量反射光强中的射频拍频项'}
};
const ybModules={
  laser:{...standardModules.laser,name:'1112 nm 激光',description:'基频载波分为参考腔锁频支路和倍频实验光支路'},
  eom:{...standardModules.eom,name:'双音 EOM',description:'同一相位调制器叠加移频音与 PDH 调制音'},
  cavity:{...standardModules.cavity,name:'参考腔',description:'选择负一级移频边带与腔模共振，PD 接收反射光'},
  detector:{...standardModules.detector,name:'反射 PD',field:null,description:'腔反射光强拍频进入 Moku Input 1'},
  shg:{name:'倍频 SHG',icon:'wave',color:'#8dd9b3',field:null,description:'在实验光支路中将 1112 nm 载波倍频至 556 nm'},
  green:{name:'实验 AOM',icon:'turn',color:'#8dd9b3',field:null,description:'556 nm 输出通过两次正向移频后送往原子'},
  drive:{...standardModules.drive,name:'DDS CH6',description:'10 MHz 调制音经独立功放进入射频合束器；记录振幅 0.04 V、初相 0°'},
  shift:{...standardModules.drive,name:'SynthNV',field:'shiftFrequency',description:'移频音经另一功放进入合束器；频率图为 420 MHz，设备截图为 445 MHz、4.122 dBm'},
  combiner:{name:'RF 合束',icon:'link',color:'#8bb9e8',field:null,description:'两路经各自功放放大后相加，共同送入 EOM'},
  lo:{...standardModules.lo,name:'Input 2 · PLL',field:'phase',description:'Moku 在 Input 2 跟踪外部参考；移相后送入混频器 LO'},
  mixer:{...standardModules.mixer,name:'混频 / 低通',description:'Input 1 的反射 PD 信号和移相参考混频，100 kHz 低通输出误差'},
  servo:{...standardModules.servo,name:'快环 · AOM',description:'快速 PI 驱动 AOM 校正频率。快环输出同时作为慢环的输入'},
  slow:{...standardModules.servo,name:'慢环 · PZT',field:null,description:'慢环根据快环的持续输出调节激光 PZT，逐渐卸载快 AOM'}
};
let modules=standardModules;
function lockModules(p){
  const nodes={...ybModules};
  nodes.laser={...nodes.laser,name:p.seed+' nm 激光',description:'基频载波分至参考腔锁频支路与实验支路'};
  nodes.cavity={...nodes.cavity,name:p.cavity,description:orderLabel()+'移频边带与参考腔共振，反射光送往 PD'};
  nodes.drive={...nodes.drive,name:p.dds,description:'PDH 调制音记录为 10 MHz、'+p.amplitude};
  nodes.shift={...nodes.shift,name:p.drive,description:p.sourceNote};
  nodes.shg={...nodes.shg,description:p.seed+' nm 载波倍频至 '+p.nm+' nm'};
  nodes.green={...nodes.green,description:p.nm+' nm 实验支路经双程 AOM 净移频 +'+(2*p.aom)+' MHz'};
  nodes.mixer={...nodes.mixer,description:'反射 PD 和移相参考混频，低通 '+p.filter+' kHz 输出误差'};
  if(!dualLoop()){
    delete nodes.slow;
    nodes.servo={...nodes.servo,name:'PZT 反馈',description:'解调误差经 PI 反馈到激光器 PZT'};
  }
  if(transmissionMonitor()){
    delete nodes.shg;
    nodes.trans={...nodes.detector,name:'透射 PD',description:'独立监测腔透射，PZT 锁定后查看透射峰'};
  }
  return nodes;
}
function syncBenchMode(){
  const p=profile();
  modules=p?lockModules(p):standardModules;
  $('#pdh-bench').classList.toggle('yb-bench',isYbMode());
  $('#yb-frequency-chain').hidden=!isYbMode();
  $('#detuning-name').textContent=p?orderLabel()+'边带失谐':'当前频率失谐';
  $('#detuning-note').textContent=p?'Δν = ν载波 '+(lockSidebandOrder(config)>0?'+':'−')+' f移频 − ν腔':'Δν = νlaser − νcavity';
  $('#control-note').textContent=dualLoop()?'快 AOM + 慢 PZT':p?'单路激光 PZT':'虚拟执行器 ±2 MHz';
  $('#optical-power-label').textContent=isYbMode()?'反射 PD 功率':'腔透射功率';
  $('#optical-power-legend').textContent=isYbMode()?'反射 PD / %':'透射 / %';
  $('#transmission-monitor').hidden=!transmissionMonitor();$('#trans-legend').hidden=!transmissionMonitor();
  $('#frequency-plot').setAttribute('aria-label',`PDH 误差与${transmissionMonitor()?'反射和透射归一化功率':p?'反射 PD 归一化功率':'腔透射功率'}随频率失谐变化，点击可设置自由失谐`);
  $('#correction-legend').textContent=dualLoop()?'快 AOM':p?'激光 PZT':'反馈修正';
  $('#slow-legend').hidden=!dualLoop();
  $('#rf-path-label').textContent=p?'DDS + '+p.drive+' → EOM':'RF1 → EOM';
  $('#lo-path-label').textContent=isYbMode()?'Input 2 → PLL → 混频':'RF2 → 混频器 LO';
  $('.pdh-title-row h1').textContent=p?p.nm+' nm 侧带锁频':'PDH 锁频实验室';
  $('[data-view=near]').textContent=p?orderLabel()+'共振附近':'共振附近';
  if(p){
    $('#yb-frequency-chain').setAttribute('aria-label',p.nm+' nm 频率账本');
    $('#seed-name').textContent=p.seed+' nm 基频载波';
    $('#shg-name').textContent=transmissionMonitor()?'入腔正一级边带':p.nm+' nm 倍频输出';
    $('#atom-reference-name').textContent=transmissionMonitor()?'相对 ¹⁷⁴Yb⁺ 再泵浦线 · 名义差':'相对取整原子线 · 名义差';
    $('#frequency-note').textContent=p.frequencyNote;
  }
  positions={};customLayout=false;activeModule=isYbMode()?'shift':'drive';
  arrangeBench();renderBench();selectModule(activeModule,false);
}
function demodPhase() {
  return prepared.phase + state.phaseSlipRad;
}
function phaseDegrees() {
  const degrees = demodPhase() * 180 / Math.PI;
  return ((degrees + 180) % 360 + 360) % 360 - 180;
}
function moduleValue(key) {
  if(isYbMode()){
    switch(key){
      case 'shift': return fmt(config.shiftFrequency,3)+' MHz';
      case 'drive': return fmt(config.modulation,6)+' MHz';
      case 'combiner': return '两路功放 → Σ';
      case 'laser': return profile().seed+' nm · 基频';
      case 'eom': return 'β '+fmt(config.shiftBeta)+' / '+fmt(config.beta);
      case 'shg': return profile().nm+' nm · 2ν基频';
      case 'green': return '+2 × '+profile().aom+' MHz';
      case 'cavity': return lockFrequencies(config,0).cavityTHz+' THz';
      case 'detector': return 'Moku · Input 1';
      case 'trans': return fmt(state.signal.transmission*100,2)+'%';
      case 'lo': return '移相 '+fmt(config.phase,1)+'°';
      case 'mixer': return 'LPF '+profile().filter+' kHz';
      case 'servo': return (config.closed&&!scanning?'投入 ':'旁路 ')+signed(dualLoop()?state.fastActuator:state.actuator,1)+' kHz';
      case 'slow': return (config.closed&&config.slowEnabled&&!scanning?'积分 ':'保持 ')+signed(state.slowActuator,1)+' kHz';
    }
  }
  switch (key) {
    case 'drive': return fmt(config.modulation, 6) + ' MHz';
    case 'lo': return fmt(config.loFrequency, 6) + ' MHz';
    case 'mixer': return 'θ = ' + fmt(phaseDegrees(), 1) + '°';
    case 'laser': return 'Δ₀ ' + signed(config.offset) + ' kHz';
    case 'eom': return 'β = ' + fmt(config.beta) + ' rad';
    case 'splitter': return '1 → 2 · 2 → 3';
    case 'cavity': return 'FWHM ' + fmt(config.linewidth) + ' kHz';
    case 'servo': return 'Kp ' + fmt(config.kp) + ' · Ki ' + fmt(config.ki);
    case 'detector': return 'R = ' + fmt(state.signal.reflection * 100, 1) + ' %';
  }
}
function arrangeBench() {
  const bench=$('#pdh-bench');
  const rows = isYbMode()?[
    ['drive','combiner','shift',transmissionMonitor()?'trans':null,'lo'],
    ['green','eom','cavity','detector','mixer'],
    [transmissionMonitor()?null:'shg','laser',dualLoop()?'slow':null,'servo']
  ]:[
    ['laser', 'eom', 'splitter', 'cavity'],
    [null, 'drive', 'lo', 'detector'],
    ['servo', null, 'mixer']
  ];
  const columnStep=((bench.clientWidth||(isYbMode()?740:620))-48-126)/(rows[0].length-1);
  const rowStep=((bench.clientHeight||344)-(isYbMode()?108:128))/(rows.length-1);
  rows.forEach((row, i) => row.forEach((key, column) => {
    if (key) positions[key] = {x:24 + column * columnStep, y:38 + i * rowStep};
  }));
}
function renderBench() {
  if(!Object.keys(positions).length)arrangeBench();
  $('#bench-nodes').innerHTML=Object.entries(modules).map(([key,m],i)=>`<button class="bench-node ${activeModule===key?'active':''}" data-module="${key}" style="left:${positions[key].x}px;top:${positions[key].y}px;--accent:${m.color}" aria-label="${m.name}，拖动排布或点击定位参数"><span class="bench-port left"></span><span class="bench-node-top"><span class="bench-node-name">${icon(m.icon)}${m.name}</span><small>${String(i+1).padStart(2,'0')}</small></span><span class="bench-value" data-module-value="${key}">${moduleValue(key)}</span><span class="bench-port right"></span></button>`).join('');
  drawWires();
}
function drawWires() {
  const p=positions;if(!p.laser)return;
  const nodeHeight=isYbMode()?58:72;
  const left=k=>[p[k].x,p[k].y+nodeHeight/2],right=k=>[p[k].x+126,p[k].y+nodeHeight/2],top=k=>[p[k].x+63,p[k].y],bottom=k=>[p[k].x+63,p[k].y+nodeHeight];
  const curve=(a,b)=>`M${a} C${(a[0]+b[0])/2},${a[1]} ${(a[0]+b[0])/2},${b[1]} ${b}`;
  const vertical=(a,b)=>`M${a} C${a[0]},${(a[1]+b[1])/2} ${b[0]},${(a[1]+b[1])/2} ${b}`;
  const link=(d,kind,marker)=>`<path class="bench-wire ${kind}" d="${d}" marker-end="url(#pdh-arrow-${marker})"/>`;
  let wires=`<defs>${[['optical','#e5a38f'],['rf','#88b7ec'],['lo','#e5bd80'],['feedback','#8dd9b3']].map(([id,color])=>`<marker id="pdh-arrow-${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M1 1 7 4 1 7" fill="none" stroke="${color}" stroke-width="1.2"/></marker>`).join('')}</defs>`;
  if(isYbMode()){
    const feedback=(!config.closed||scanning)?'feedback disabled':'feedback';
    const join=(a,b,kind,up=false)=>link((up?vertical:curve)(a,b),kind,kind.split(' ')[0]);
    wires+=transmissionMonitor()?join(left('laser'),bottom('green'),'optical')+join(top('cavity'),bottom('trans'),'optical',true):join(left('laser'),right('shg'),'optical')+join(top('shg'),bottom('green'),'optical',true);
    wires+=join(top('laser'),bottom('eom'),'optical',true)+join(right('eom'),left('cavity'),'optical')+join(right('cavity'),left('detector'),'optical');
    wires+=join(right('drive'),left('combiner'),'rf')+join(left('shift'),right('combiner'),'rf')+join(bottom('combiner'),top('eom'),'rf',true);
    wires+=join(right('detector'),left('mixer'),'rf')+join(bottom('lo'),top('mixer'),'lo',true);
    const slowFeedback=config.slowEnabled?feedback:'feedback disabled';
    wires+=join(bottom('mixer'),top('servo'),feedback,true);
    wires+=dualLoop()?join(left('servo'),right('slow'),slowFeedback)+join(left('slow'),right('laser'),slowFeedback):join(left('servo'),right('laser'),feedback);
    $('#bench-wires').innerHTML=wires;return;
  }
  wires+=link(curve(right('laser'),left('eom')),'optical','optical');
  wires+=link(curve(right('eom'),left('splitter')),'optical','optical');
  const a=right('splitter'),b=left('cavity');
  wires+=link(curve([a[0],a[1]-7],[b[0],b[1]-7]),'optical','optical');
  wires+=link(curve([b[0],b[1]+7],[a[0],a[1]+7]),'optical','optical');
  wires+=link(vertical(bottom('splitter'),top('detector')),'optical','optical');
  const pd = bottom('detector'), rfInput = right('mixer');
  wires+=link(`M${pd} V${rfInput[1]} H${rfInput[0]}`,'rf','rf');
  function sourceLead(start, end, kind, caption) {
    const labelX = (start[0] + end[0]) / 2 + 8;
    const labelY = (start[1] + end[1]) / 2 + 4;
    return link(vertical(start, end), kind, kind)
      + `<text class="rf-lead-label ${kind}" x="${labelX}" y="${labelY}">${caption}</text>`;
  }
  wires+=sourceLead(top('drive'),bottom('eom'),'rf','相位驱动');
  wires+=sourceLead(bottom('lo'),top('mixer'),'lo','LO 输入');
  const feedback=(!config.closed||scanning)?'feedback disabled':'feedback';
  wires+=link(curve(left('mixer'),right('servo')),feedback,'feedback');
  wires+=link(vertical(top('servo'),bottom('laser')),feedback,'feedback');
  $('#bench-wires').innerHTML=wires;
}
function selectModule(key,focus=true) {
  activeModule=key;$$('.bench-node').forEach(n=>n.classList.toggle('active',n.dataset.module===key));
  $('#bench-selection').textContent=`${modules[key].name} · ${modules[key].description}`;
  if(focus&&key==='slow'&&dualLoop()){
    showParameters();const input=$('#slow-toggle');input.focus({preventScroll:true});input.scrollIntoView({block:'nearest'});return;
  }
  if(focus&&modules[key].field){
    const field=modules[key].field;
    showParameters();
    const input=$(`#field-${field}`);input.focus({preventScroll:true});input.scrollIntoView({block:'nearest',behavior:'auto'});
    const wrap=input.closest('.pdh-field');wrap.classList.add('highlight');setTimeout(()=>wrap.classList.remove('highlight'),1000);
  }
}
function updateBenchValues() {$$('[data-module-value]').forEach(e=>{const value=moduleValue(e.dataset.moduleValue);e.textContent=value;e.title=value;});$('#pdh-bench').classList.toggle('live',playing);}

function toast(message,error=false) {clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').className=`visible${error?' error':''}`;toastTimer=setTimeout(()=>$('#toast').className='',3500);}
function saveConfig() {queuePDHSnapshot();clearTimeout(saveTimer);saveTimer=setTimeout(()=>{try{localStorage.setItem(STORAGE,JSON.stringify(config));$('#save-label').textContent='参数已保存到本地';}catch{$('#save-label').textContent='本地保存不可用';toast('请导出配置保存参数',true);}},250);}
function refreshCurve() {
  prepared=preparePDH(config);
  span=spectralView==='near'?config.linewidth*5:Math.max((isYbMode()?config.shiftFrequency:config.modulation)*1300,config.linewidth*5);
  curve=samplePDH(prepared,span);
  const fraction = sidebandPowers(config.beta).find(order=>order.order===1).power;
  if(isYbMode()){
    const shiftPower=sidebandPowers(config.shiftBeta).find(order=>order.order===-1).power;
    $('#rf-sidebands').textContent=`锁定 ν载波 ${lockSidebandOrder(config)>0?'+':'−'} ${fmt(config.shiftFrequency,3)} MHz · 两侧 ±${fmt(config.modulation,6)} MHz 分量各占 ${fmt(100*shiftPower*fraction,4)}%`;
    return;
  }
  $('#rf-sidebands').textContent = config.beta === 0
    ? 'β = 0，仅有光学载波'
    : `一阶边带 ν₀ ± ${fmt(config.modulation,6)} MHz · 每条占总光功率 ${fmt(fraction*100,4)}%`;
}
function resetState() {state=createPDHState(config);trace=[];markers=[];steps=0;remainder=0;appendTrace();}
function appendTrace() {
  const sample={t:state.t,detuning:state.detuning,error:state.signal.error,control:state.actuator,transmission:state.signal.transmission,closed:config.closed&&!scanning,locked:state.locked,filteredError:state.filteredError,beatHz:beatFrequencyHz(config),phaseDeg:phaseDegrees()};
  if(isYbMode())Object.assign(sample,{reflection:state.signal.reflection,phaseSetting:config.phase},lockFrequencies(config,state.detuning));
  if(dualLoop())Object.assign(sample,{fast:state.fastActuator,slow:state.slowActuator,slowEnabled:config.closed&&config.slowEnabled&&!scanning});
  trace.push(sample);
  if(trace.length>3000)trace.splice(0,trace.length-3000);
}
function changeConfig(key,value) {
  const ybShift=isYbMode()&&key==='shiftFrequency';
  let nextOffset=config.offset;
  if(ybShift) {
    nextOffset=coarseOffsetAfterShift(config,state,value);
    const [lo,hi]=pdhOffsetLimits(config);
    if(nextOffset<lo||nextOffset>hi){
      $$('[data-key=shiftFrequency]').forEach(el=>{el.value=config.shiftFrequency;});
      toast('调整后的边带失谐超出模拟范围，请先调整自由失谐',true);return;
    }
  }
  const previous=config[key];
  config[key]=value;preset='custom';$('#preset').value='custom';
  $$(`[data-key="${key}"]`).forEach(el=>{if(el!==document.activeElement)el.value=value;el.removeAttribute('aria-invalid');});
  refreshCurve();
  if(ybShift){
    syncLockShift(state,config,prepared);
    // Re-express the same free laser frequency in the new sideband reference frame.
    config.offset=Number(nextOffset.toFixed(6));state.coarseShiftMHz=value;
    $('#field-offset').value=config.offset;
  }else if(isYbMode()){
    if(key==='offset'){state.detuning+=value-previous;state.hold=0;state.locked=false;}
    state.signal=opticalSignal(state.detuning,prepared,demodPhase());
  }else if(state.t===0)state=createPDHState(config);
  else state.signal=opticalSignal(state.detuning,prepared,demodPhase());
  syncOffsetRange();
  saveConfig();drawWires();renderReadouts();drawPlots();
}
function syncOffsetRange() {
  const input=$('input[type=range][data-key=offset]');if(!input)return;
  const [min,max]=pdhFieldLimits('offset'),low=Math.max(-span,min),high=Math.min(span,max);
  input.min=low;input.max=high;input.value=clamp(config.offset,low,high);
  const foot=input.nextElementSibling;foot.firstElementChild.textContent=fmt(low);foot.lastElementChild.textContent=fmt(high);
}

function renderReadouts() {
  latestStatus=pdhStatus(state,config,prepared,playing,scanning);
  $('#lock-status').dataset.tone=latestStatus.tone;$('#lock-status').innerHTML=`<i class="dot"></i>${latestStatus.name}`;
  $('#metric-detuning').textContent=signed(state.detuning,1);$('#metric-error').textContent=signed(state.filteredError,3);
  if(isYbMode()){
    const frequencies=lockFrequencies(config,state.detuning);
    $('#rf-beat').textContent=`外部参考 ${fmt(config.modulation,6)} MHz · 移相 ${fmt(config.phase,1)}° · 低通 ${profile().filter} kHz`;
    $('#yb-seed').textContent=frequencies.carrierTHz.toFixed(8)+' THz';
    $('#yb-shg').textContent=(transmissionMonitor()?frequencies.sidebandTHz:frequencies.harmonic*frequencies.carrierTHz).toFixed(8)+' THz';
    $('#yb-atoms').textContent=frequencies.atomLightTHz.toFixed(8)+' THz';
    $('#yb-atomic-delta').textContent=signed(frequencies.atomDetuningMHz,3)+' MHz';
    if(transmissionMonitor())$('#yb-transmission').textContent=fmt(state.signal.transmission*100,2)+'%';
  }else $('#rf-beat').textContent=`差频 f₂ − f₁ = ${signed(beatFrequencyHz(config),5)} Hz · 解调相位 ${signed(phaseDegrees(),1)}°`;
  $('#metric-transmission').textContent=fmt((isYbMode()?state.signal.reflection:state.signal.transmission)*100,1);$('#metric-control').textContent=signed(state.actuator,1);
  $('#clock-label').textContent=`t = ${state.t.toFixed(2)} s`;
  const slope=discriminatorSlope(prepared,demodPhase())*1000;
  $('#slope-value').textContent=`D₀ ${signed(slope,2)} a.u./MHz`;
  const recent=trace.filter(d=>d.t>=state.t-1);
  const rms=recent.length?Math.sqrt(recent.reduce((a,d)=>a+d.detuning*d.detuning,0)/recent.length):Math.abs(state.detuning);
  $('#rms-value').textContent=`1 s RMS ${fmt(rms,2)} kHz`;
  const play=$('[data-action=play]'),playLabel=playing?'暂停模拟':state.t?'继续模拟':'开始模拟';
  if(play.getAttribute('aria-label')!==playLabel){play.innerHTML=`${icon(playing?'pause':'play')}<span>${playLabel}</span>`;play.setAttribute('aria-label',playLabel);play.title=playLabel;}
  const scan=$('[data-action=scan]'),scanLabel=scanning?'停止扫频':'扫频预览';
  if(scan.getAttribute('aria-label')!==scanLabel){scan.innerHTML=`${icon('wave')}<span>${scanLabel}</span>`;scan.classList.toggle('active',scanning);scan.setAttribute('aria-label',scanLabel);scan.title=scanLabel;}
  const yb=isYbMode();
  const diagnostic={
    beat:['两台射频源有差频','独立时钟使解调相位随时间变化，误差斜率也会转动。调整 RF2 的设定频率或相对钟差可比较变化速度。','warn'],
    paused:[state.t?'模拟已暂停':yb?orderLabel()+'侧带工作点已就绪':'双射频源已就绪',yb?(dualLoop()?'从参考腔共振附近开始模拟，观察快 AOM 捕获、慢 PZT 卸载和倍频实验光的频率。':'先扫描反射谷并缩小扫描半幅，然后关扫并启用单路 PZT 反馈。'+(transmissionMonitor()?'检查独立透射 PD 的共振峰。':'')):beatFrequencyHz(config)!==0?'开始模拟后可观察相对相位漂移，以及鉴频斜率随之变化。':'开始模拟后观察反馈如何校正失谐。点击“扫频预览”可先寻找中心共振。',''],
    scan:['正在扫描腔响应',yb?`10 Hz 锯齿扫描 · 中心 ${signed(config.offset,1)} kHz · 半幅 ±${fmt(config.scanHalfSpanKHz)} kHz。缩小半幅后可观察反射谷及误差过零点。`:'反馈已暂时旁路。切换“载波与边带”查看侧带零点；点击曲线可以选定新的自由失谐。',''],
    open:['当前为开环运行','启用左侧 PI 反馈，观察残余失谐和反馈修正的变化。','warn'],
    weak:['鉴频信号不足',yb?'检查移频边带和 10 MHz 调制边带的功率，以及 Moku 解调相位。':'调制深度过小或解调相位接近正交，都会减小零点斜率。可恢复 β = 0.30、φ = 0° 再观察。','warn'],
    positive:['反馈方向与鉴频斜率不匹配','相位反转会改变误差信号方向。调整解调相位或反转反馈极性，观察闭环是否恢复。','error'],
    saturated:['虚拟执行器已到达修正限幅','当前修正范围为 ±2 MHz。减小自由失谐或扰动，再观察是否能够捕获中心共振。','error'],
    locked:[yb?'已锁定'+orderLabel()+'移频边带':'已捕获中心共振','残余失谐连续 200 ms 小于腔线宽的 5%。注入 +200 kHz 阶跃，观察反馈的恢复过程。',''],
    capture:[yb?'正在捕获'+orderLabel()+'移频边带':'正在捕获中心共振','反馈以误差信号为依据调整频率。若持续振荡，可尝试降低增益或减小反馈延迟。','warn']
  }[latestStatus.key];
  const diag=$('#diagnostics'),text=diagnostic[0]+'|'+diagnostic[1];
  if(diag.dataset.message!==text){diag.dataset.message=text;diag.className=`pdh-diagnostics ${diagnostic[2]}`;diag.innerHTML=`${icon(latestStatus.key==='locked'?'check':'info')}<div><strong>${diagnostic[0]}</strong>${diagnostic[1]}</div>`;}
  updateBenchValues();
}

function canvasContext(id) {
  const canvas=$(id),{width:w,height:h}=canvas.getBoundingClientRect(),dpr=Math.min(2,devicePixelRatio||1);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
  const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.font='12px "Cascadia Code",Consolas,monospace';ctx.lineWidth=1;ctx.lineJoin='round';
  return {ctx,w,h};
}
function drawGrid(ctx,w,h,xmin,xmax,ymin,ymax,xFormat,yFormat,rightAxis=false) {
  const m={left:48,right:rightAxis?37:17,top:21,bottom:39},pw=w-m.left-m.right,ph=h-m.top-m.bottom;
  const X=x=>m.left+(x-xmin)/(xmax-xmin)*pw,Y=y=>m.top+(ymax-y)/(ymax-ymin)*ph;
  ctx.textBaseline='middle';
  for(let i=0;i<=4;i++) {
    const y=m.top+ph*i/4,v=ymax-(ymax-ymin)*i/4;
    ctx.strokeStyle='#27363d';ctx.beginPath();ctx.moveTo(m.left,y);ctx.lineTo(w-m.right,y);ctx.stroke();
    ctx.fillStyle='#80959f';ctx.textAlign='right';ctx.fillText(yFormat(v),m.left-8,y);
  }
  for(let i=0;i<=4;i++) {
    const x=m.left+pw*i/4,v=xmin+(xmax-xmin)*i/4;
    ctx.strokeStyle='#243138';ctx.beginPath();ctx.moveTo(x,m.top);ctx.lineTo(x,h-m.bottom);ctx.stroke();
    ctx.fillStyle='#80959f';ctx.textAlign='center';ctx.fillText(xFormat(v),x,h-m.bottom+16);
  }
  return {X,Y,m,pw,ph};
}
function line(ctx,points,X,Y,color,dash=[]) {
  if(!points.length)return;ctx.save();ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=1.7;ctx.setLineDash(dash);
  points.forEach((p,i)=>{if(i)ctx.lineTo(X(p.x),Y(p.y));else ctx.moveTo(X(p.x),Y(p.y));});ctx.stroke();ctx.restore();
}
function drawFrequency() {
  if(!$('#frequency-plot').clientWidth)return;
  const {ctx,w,h}=canvasContext('#frequency-plot');
  const phase = demodPhase();
  const cos = Math.cos(phase), sin = Math.sin(phase);
  const errorPoints = curve.map(p => ({x:p.x, y:p.i*cos+p.q*sin}));
  const ymax=Math.max(isYbMode()?.0001:.05,...curve.map(p=>Math.hypot(p.i,p.q)))*1.2;
  const isMHz=span>=2000;
  const g=drawGrid(ctx,w,h,-span,span,-ymax,ymax,x=>fmt(x/(isMHz?1000:1),2),y=>fmt(y,ymax<.01?4:2),true),{X,Y,m,ph}=g;
  plotGeometry={...g,w,h,span};
  ctx.fillStyle='#a0e7c708';ctx.fillRect(X(-config.linewidth/2),m.top,X(config.linewidth/2)-X(-config.linewidth/2),ph);
  ctx.strokeStyle='#738d7e';ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(X(0),m.top);ctx.lineTo(X(0),h-m.bottom);ctx.moveTo(m.left,Y(0));ctx.lineTo(w-m.right,Y(0));ctx.stroke();ctx.setLineDash([]);
  ctx.save();ctx.beginPath();ctx.rect(m.left,m.top,g.pw,ph);ctx.clip();
  const intensity=isYbMode()?'reflection':'transmission';
  line(ctx,curve.map(p=>({x:p.x,y:p[intensity]})),X,v=>m.top+(1-v)*ph,'#8bb9e8');
  if(transmissionMonitor())line(ctx,curve.map(p=>({x:p.x,y:p.transmission})),X,v=>m.top+(1-v)*ph,'#c9a6df');
  line(ctx,errorPoints,X,Y,'#a0e7c7');
  if(Math.abs(state.detuning)<=span){const x=X(state.detuning),y=Y(state.signal.error);ctx.setLineDash([3,4]);ctx.strokeStyle='#e5bd8077';ctx.beginPath();ctx.moveTo(x,m.top);ctx.lineTo(x,h-m.bottom);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#d7fbe5';ctx.beginPath();ctx.arc(x,y,3.5,0,2*Math.PI);ctx.fill();}
  if(isYbMode()&&Math.abs(state.detuning)<=span){ctx.fillStyle='#8bb9e8';ctx.beginPath();ctx.arc(X(state.detuning),m.top+(1-state.signal.reflection)*ph,3,0,2*Math.PI);ctx.fill();}
  ctx.restore();
  if(isYbMode()&&spectralView==='wide'){
    ctx.fillStyle='#afc1bb';ctx.textAlign='center';
    const m=lockSidebandOrder(config),carrierX=m*config.shiftFrequency*1000;
    for(const [x,label] of [[carrierX,'载波'],[0,signed(m,0)+' 锁点'],[-carrierX,signed(2*m,0)+' 阶']]){
      ctx.fillText(label,X(x),g.m.top-10);
    }
  }
  ctx.fillStyle='#7598b6';ctx.textAlign='left';ctx.fillText('100',w-m.right+7,m.top);ctx.fillText('0',w-m.right+7,m.top+ph);
  ctx.textAlign='center';ctx.fillStyle='#8ca0aa';ctx.fillText(`${isYbMode()?orderLabel()+'边带相对腔模':'频率失谐'} Δν / ${isMHz?'MHz':'kHz'}`,m.left+g.pw/2,h-6);
}
function drawTime() {
  if(!$('#time-plot').clientWidth)return;
  const {ctx,w,h}=canvasContext('#time-plot');
  const end=Math.max(8,state.t),start=Math.max(0,end-8),points=trace.filter(p=>p.t>=start),values=points.flatMap(p=>dualLoop()?[Math.abs(p.detuning),Math.abs(p.fast),Math.abs(p.slow)]:[Math.abs(p.detuning),Math.abs(p.control)]);
  const extent=Math.max(50,...values)*1.2;
  const g=drawGrid(ctx,w,h,start,end,-extent,extent,x=>fmt(x,1),y=>fmt(y,0)),{X,Y,m,pw,ph}=g;
  ctx.fillStyle='#a0e7c708';ctx.fillRect(m.left,Y(config.linewidth*.05),pw,Y(-config.linewidth*.05)-Y(config.linewidth*.05));
  ctx.save();ctx.beginPath();ctx.rect(m.left,m.top,pw,ph);ctx.clip();
  ctx.setLineDash([3,4]);ctx.strokeStyle='#6a8475';ctx.beginPath();ctx.moveTo(m.left,Y(0));ctx.lineTo(w-m.right,Y(0));ctx.stroke();ctx.setLineDash([]);
  line(ctx,points.map(p=>({x:p.t,y:p.detuning})),X,Y,'#a0e7c7');
  line(ctx,points.map(p=>({x:p.t,y:dualLoop()?p.fast:p.control})),X,Y,'#e5bd80');
  if(dualLoop())line(ctx,points.map(p=>({x:p.t,y:p.slow})),X,Y,'#b6a3e0');
  for(const event of markers.filter(e=>e.t>=start)){ctx.strokeStyle='#e5a38f66';ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(X(event.t),m.top);ctx.lineTo(X(event.t),m.top+ph);ctx.stroke();ctx.setLineDash([]);}
  ctx.restore();ctx.textAlign='center';ctx.fillStyle='#8ca0aa';ctx.fillText('模拟时间 / s',m.left+pw/2,h-6);
  if(!state.t){ctx.fillStyle='#a2b2b9';ctx.fillText('开始模拟后显示锁定过程',m.left+pw/2,m.top+ph*.35);}
}
function drawPlots(){drawFrequency();drawTime();}

function startSimulation() {
  if(playing)return;playing=true;lastFrame=performance.now();lastDraw=0;
  function tick(now){
    if(!playing)return;
    remainder+=Math.min(.08,Math.max(0,(now-lastFrame)/1000));lastFrame=now;
    while(remainder>=PDH_DT){stepPDH(state,config,prepared,{scanning,scanSpan:span});steps++;remainder-=PDH_DT;if(steps%5===0)appendTrace();}
    if(now-lastDraw>=33){renderReadouts();drawPlots();lastDraw=now;}
    frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);renderReadouts();
}
function pauseSimulation(){playing=false;cancelAnimationFrame(frame);renderReadouts();drawPlots();}
function toggleScan(){
  if(scanning){scanning=false;if(!isYbMode()){config.offset=clamp(state.detuning,...pdhOffsetLimits(config));preset='custom';}pauseSimulation();resetState();saveConfig();}
  else{scanning=true;state.integral=0;state.actuator=0;markers.push({t:state.t,label:'scan'});startSimulation();}
  renderControls();drawWires();renderReadouts();drawPlots();
}
function loadPreset(name) {
  pauseSimulation();scanning=false;preset=name;
  const yb=Object.hasOwn(pdhPresets,name);
  config=yb?{...pdhPresets[name]}:{...PDH_DEFAULTS};
  if(!yb&&name!=='dual')config.clockPpm=0;
  if(name==='reverse')config.phase=180;
  if(name==='delay'){config.kp=3.5;config.ki=65;config.delay=50;}
  if(name==='nomod')config.beta=0;
  refreshCurve();resetState();renderControls();syncBenchMode();renderReadouts();drawPlots();saveConfig();toast(yb?'已按所选移频粗调至'+orderLabel()+'锁点附近':'场景已载入，点击开始模拟');
}
const compactPDH = matchMedia('(max-width:760px)');
function showParameters(){
  pdhDock.reveal('parameters');
  if(compactPDH.matches && !inStudioWorkspace()){
    modal('实验参数','');
    const body=$('.modal-body',pdhDialog);
    body.classList.add('pdh-controls');
    body.append(parameterFields);
  }
}
function restoreParameterFields(){
  if(pdhDialog.contains(parameterFields))parameterPane.append(parameterFields);
}
pdhDialog.addEventListener('close',restoreParameterFields);
compactPDH.addEventListener('change',()=>{if(!compactPDH.matches && pdhDialog.contains(parameterFields))pdhDialog.close();});
function modal(title,html){
  restoreParameterFields();
  pdhDialog.setAttribute('aria-labelledby','pdh-dialog-title');
  pdhDialog.innerHTML=`<div class="modal-head"><h2 id="pdh-dialog-title">${title}</h2><button class="icon-btn" data-action="close-modal" aria-label="关闭${title}">${icon('close')}</button></div><div class="modal-body">${html}</div>`;
  if(!pdhDialog.open)pdhDialog.showModal();
}
function showModel() {
  if(isYbMode()&&!dualLoop()){
    const p=profile(),f=lockFrequencies(config);
    modal(p.nm+' nm 激光的侧带锁定',`
      <h3>${p.cavity} · 正一级边带</h3>
      <p>${p.seed} nm 光在参考腔支路经过双音 EOM。${p.drive} 提供移频音，${p.dds} 提供 10 MHz PDH 调制，DDS 记录振幅 ${p.amplitude}。${p.sourceNote}</p>
      <div class="model-formula">νₘ,ₙ = ν载波 + m f移频 + n fPDH<br>功率占比 = Jₘ(β移频)² Jₙ(βPDH)²<br>目标共振 m = +1, n = 0<br>Δν = ν载波 + f移频 − ν腔</div>
      <h3>${p.nm} nm ${transmissionMonitor()?'¹⁷⁴Yb⁺ 再泵浦光':'Yb 原子冷却光'}</h3>
      <div class="model-formula">ν腔 ≈ ${f.cavityTHz} THz<br>锁定时 ν载波 = ν腔 − f移频<br>ν实验 = ${transmissionMonitor()?'ν载波':'2ν载波'} + ${2*p.aom} MHz<br>原子参考 ≈ ${f.atomicTHz} THz</div>
      <p>${p.frequencyNote} ${transmissionMonitor()?'935 nm 载波直接进入实验 AOM。':'实验支路将基频倍频后通过 +140 MHz 双程 AOM。'}</p>
      <h3>扫描与单路 PZT 捕获</h3>
      <p>腔反射 PD 接 Moku Input 1。Input 2 的外部参考经 PLL 和移相后进入混频器 LO。记录解调相位为 ${p.defaults.phase}°，低通为 ${p.filter} kHz。用 PZT 偏置将 10 Hz 扫描的反射凹口居中，逐次减小半幅，调相位使误差峰峰值最大。关扫后将误差信号反馈到 PZT。</p>
      <p>${p.monitor} 记录中的波长计${transmissionMonitor()?'读取 935 nm 载波 320.57164 THz，PZT 偏置电源为 CH2，照片显示 5.0 V。11 月 26 日修订记录中，P、I、D 三项均启用，比例增益 −10.7 dB，积分器与比例项的交越频率 4.201 kHz，微分器与比例项的交越频率 97.61 kHz。交互模型使用单路 PI 近似 PZT 捕获过程，省略微分支路。':'读取实验 AOM 后的 751.52661 THz，PZT 偏置电源为 CH1，照片显示 9.4 V。'} 页面以自由失谐模拟偏置效果，并以相对入射总功率的百分比显示探测读数。腔线宽、EOM 光相位摆幅及 PI 增益用于模拟。</p>`);return;
  }
  if(dualLoop()){
    modal('556 nm 激光的侧带锁定',`
      <h3>1112 nm 锁频支路</h3>
      <p>DDS CH6 和 SynthNV 经各自的射频功放合束，驱动同一 EOM。移频音产生高频边带，10 MHz 调制在各条高频边带周围产生 PDH 边带。腔反射 PD 接 Moku Input 1，Input 2 的外部参考经 PLL 和移相进入混频器。仪器图的相位为 71°，混频后低通为 100 kHz。</p>
      <div class="model-formula">νₘ,ₙ = ν₁₁₁₂ + m f移频 + n fPDH<br>功率占比 = Jₘ(β移频)² Jₙ(βPDH)²<br>目标共振 m = −1, n = 0<br>Δν = ν₁₁₁₂ − f移频 − ν腔</div>
      <p>两路调制深度 β 分别表示各驱动音引起的光相位摆幅，单位为 rad。计算实际 β 需要 EOM 半波电压和到达 EOM 的射频电压。页面将两者作为可调的示意参数。</p>
      <h3>556 nm 实验光频率</h3>
      <div class="model-formula">ν腔 ≈ 269.6928 THz<br>锁定时 ν₁₁₁₂ = ν腔 + f移频<br>ν₅₅₆ = 2 ν₁₁₁₂<br>ν实验 = ν₅₅₆ + 2 f实验AOM</div>
      <p>频率示意图标记 420 MHz，SynthNV 设备记录为 445 MHz、4.122 dBm。DDS CH6 的记录为 10 MHz、0.04 V、初相 0°。按相同腔模重新粗调并锁定，两种移频设置对应的实验光相差 50 MHz。实验 AOM 名义频率为 100 MHz。腔频与原子线 539.3866 THz 均经过舍入，页面以这些数值计算名义失谐。</p>
      <h3>两级反馈</h3>
      <p>误差信号经快环驱动激光器的 AOM 调制端口。慢环积分快环输出，驱动激光 PZT，逐步卸载快环的持续校正量。记录正文写快环 Out 2、慢环 Out 1，仪器截图的输出编号相反。光路图以执行器功能标识两环。</p>
      <p>扫频使用记录中的 10 Hz 锯齿波。先扫描并缩小半幅，在反射谷底附近关扫、投入快反馈。记录中的反射 PD 离共振约 4 V，调至共振后低于 3.4 V。模拟显示相对入射总功率的反射百分比，未使用实验探测器电压标定。</p>
      <p>频率扫描半幅、放大倍数、腔线宽、PI 增益及执行器动力学用于模拟。文档未给出快 AOM 的光学插入位置，模型把快、慢校正均折算为基频修正。实验光的瞬态频率据此推算。</p>`);return;
  }
  const rows = sidebandPowers(config.beta).map(({order, power}) => {
    const percent = 100 * power;
    const displayed = percent > 0 && percent < 0.001 ? percent.toExponential(2) : fmt(percent, 3);
    return `<tr><th scope="row">${order === 0 ? '载波' : signed(order, 0) + ' 阶'}</th><td>${signed(order * config.modulation, 6)}</td><td>${displayed}%</td></tr>`;
  }).join('');

  modal('PDH 模型与操作说明', `
    <h3>EOM 调制深度 β</h3>
    <p>RF1 的正弦电压使光相位周期性偏移，β 是偏移的峰值。举例说，β = 0.30 rad 时，相位相对未调制载波在 −0.30 到 +0.30 rad 之间摆动。固定 RF1 频率并增大驱动电压，弱调制时一阶边带会变强。</p>
    <div class="model-formula">相位偏移 = β sin(2π f₁t)<br>第 n 阶光频率 = ν₀ + n f₁<br>第 n 阶功率占比 = Jₙ(β)²</div>
    <table style="width:100%;text-align:right;border-spacing:0 .3em;font-variant-numeric:tabular-nums">
      <caption style="text-align:left">EOM 出射光谱 · RF1 = ${fmt(config.modulation, 6)} MHz · β = ${fmt(config.beta)} rad</caption>
      <thead><tr><th scope="col">光谱分量</th><th scope="col">相对载波 / MHz</th><th scope="col">入射总功率占比</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <h3 style="margin-top:18px">双源混频与时钟</h3>
    <p>探测器把腔反射光中相邻光谱分量的拍频送入混频器 RF 口。独立射频源 RF2 接 LO 口。两台源各用自己的时钟，实际频差 Δf = f₂ − f₁ 使相对相位持续变化。例如两台源面板均设为 10 MHz，若 RF2 的相对钟差为 +0.01 ppm，则实际频差为 +0.10 Hz，10 s 转过一周。</p>
    <p>探测信号在混频后按当时的相对相位投影到解调轴，随后通过 80 Hz 低通。Δf 较小时可以观察到鉴频斜率随相位减弱、过零、反向。较大的差频会受到低通衰减。</p>
    <div class="model-formula">x = 2Δν / FWHM<br>r(x) = (x² − i·x) / (1 + x²)<br>aₙ = Jₙ(β) · r(2(Δν + n f₁) / FWHM)<br>B = Σ aₙ · a*ₙ₊₁<br>I = −2 Im(B)，Q = 2 Re(B)<br>θ(t) = φ₀ − 2π ∫₀ᵗ Δf(t′) dt′<br>ε(t) = I cosθ(t) + Q sinθ(t)</div>
    <p>光学响应采用单共振、无损、阻抗匹配腔，保留至 ±4 阶边带。误差信号采用归一化单位 a.u.。<a href="https://www.conoptics.com/wp-content/uploads/2013/08/Pound-Drever-Hall-Technique-LIGO-T980045-00.pdf" target="_blank" rel="noreferrer">Eric Black 的 LIGO PDH 技术笔记</a></p>
    <ul class="model-list">
      <li>PI 采用 β = 0.30 的固定鉴频标定，执行器时间常数为 20 ms，修正限幅 ±2 MHz。反馈延迟可调。</li>
      <li>中心锁定的判断使用当前鉴频方向、灵敏度以及连续 200 ms 的残余失谐，失谐阈值为腔线宽的 5%。</li>
      <li>激光频率噪声相关时间为 35 ms。「注入扰动」增加持续的 +200 kHz 自由频率阶跃。扫频时旁路反馈，每 6 s 完成一次三角扫描。</li>
    </ul>`);
}
function download(text,type,name){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function exportTrace() {
  if (trace.length < 2) { toast('先运行模拟，再导出时域曲线'); return; }
  const fields = ['time_s', 'detuning_kHz', 'error_au', 'correction_kHz',
    'transmission_fraction', 'feedback_enabled', 'locked', 'filtered_error_au',
    'beat_hz', 'demod_phase_deg'];
  if(dualLoop())fields.push('reflection_fraction','fast_aom_kHz','slow_pzt_kHz','slow_feedback_enabled','moku_phase_setting_deg','seed_THz','green_THz','experiment_THz','nominal_atom_detuning_MHz');
  else if(isYbMode())fields.push('reflection_fraction','pzt_kHz','moku_phase_setting_deg','carrier_THz','selected_sideband_THz','before_aom_THz','experiment_THz','nominal_atom_detuning_MHz');
  const header=fields.join(',');
  const rows = trace.map(p => [
    p.t.toFixed(5), p.detuning.toFixed(6), p.error.toFixed(8), p.control.toFixed(6),
    p.transmission.toFixed(8), Number(p.closed), Number(p.locked),
    p.filteredError.toFixed(8), p.beatHz.toFixed(8), p.phaseDeg.toFixed(6)
  ].concat(dualLoop()?[p.reflection.toFixed(8),p.fast.toFixed(6),p.slow.toFixed(6),Number(p.slowEnabled),p.phaseSetting,p.carrierTHz.toFixed(10),p.greenTHz.toFixed(10),p.atomLightTHz.toFixed(10),p.atomDetuningMHz.toFixed(6)]:isYbMode()?[p.reflection.toFixed(8),p.control.toFixed(6),p.phaseSetting,p.carrierTHz.toFixed(10),p.sidebandTHz.toFixed(10),p.experimentTHz.toFixed(10),p.atomLightTHz.toFixed(10),p.atomDetuningMHz.toFixed(6)]:[]).join(','));
  download([header, ...rows].join('\r\n'), 'text/csv;charset=utf-8', 'PDH-simulation.csv');
  toast('已导出最近最多 30 秒的模拟数据');
}

const actions={
  play:()=>playing?pauseSimulation():startSimulation(),scan:toggleScan,
  'narrow-scan':()=>changeConfig('scanHalfSpanKHz',Math.max(pdhFieldLimits('scanHalfSpanKHz')[0],Math.round(config.scanHalfSpanKHz/2))),
  reset:()=>{pauseSimulation();scanning=false;resetState();renderControls();drawWires();renderReadouts();drawPlots();toast('已复位模拟，保留当前参数');},
  step:()=>{if(scanning){toast('请先停止扫频再注入扰动');return;}state.stepOffset+=200;state.hold=0;state.locked=false;markers.push({t:state.t,label:'+200 kHz'});if(markers.length>50)markers.shift();if(!playing)startSimulation();toast('已注入持续频率阶跃 +200 kHz');},
  controls:showParameters,
  layout:()=>{customLayout=false;arrangeBench();renderBench();toast('模块布局已复位');},
  model:showModel,'close-modal':()=>$('#pdh-modal').close(),'export-trace':exportTrace,
  'export-config':()=>{download(JSON.stringify({schema:'atom-studio/pdh-v1',parameters:config},null,2),'application/json','PDH-config.json');toast('PDH 参数配置已导出');},
  'import-config':()=>$('#pdh-import').click()
};
document.addEventListener('click',e=>{
  const crossover=e.target.closest('[data-pid-frequency]');if(crossover){updatePidProbe(Number(crossover.dataset.pidFrequency));queuePDHSnapshot();return;}
  const action=e.target.closest('[data-action]');if(action){actions[action.dataset.action]?.();return;}
  const view=e.target.closest('[data-view]');if(view){spectralView=view.dataset.view;$$('[data-view]').forEach(b=>{b.classList.toggle('active',b===view);b.setAttribute('aria-pressed',String(b===view));});refreshCurve();syncOffsetRange();drawFrequency();return;}
  const module=e.target.closest('[data-module]');if(module&&e.detail===0)selectModule(module.dataset.module);
});
document.addEventListener('input',e=>{
  if(e.target.id==='pid-probe-range'){updatePidProbe(Math.round(10**e.target.valueAsNumber));queuePDHSnapshot();return;}
  const key=e.target.dataset.key;if(!key)return;
  if(e.target.type==='range')changeConfig(key,e.target.valueAsNumber);
});
document.addEventListener('change',e=>{
  if(e.target.id==='pid-probe-hz'){
    const hz=e.target.valueAsNumber;
    if(Number.isFinite(hz)&&hz>=100&&hz<=1e6){updatePidProbe(hz);queuePDHSnapshot();}
    else {e.target.value=pidProbeHz;toast('请输入 100 Hz 至 1 MHz 的探针频率',true);}
    return;
  }
  if(e.target.dataset.key&&e.target.type==='number'){
    const key=e.target.dataset.key,value=e.target.valueAsNumber,[min,max]=pdhFieldLimits(key);
    if(!Number.isFinite(value)||value<min||value>max){
      e.target.value=config[key];toast(`请输入 ${fmt(min,6)} 至 ${fmt(max,6)} 的数值`,true);
    }else changeConfig(key,value);
  }
  if(e.target.id==='preset'&&e.target.value!=='custom')loadPreset(e.target.value);
  if(e.target.id==='loop-toggle'){changeConfig('closed',e.target.checked);state.hold=0;state.locked=false;if(isYbMode())$('#slow-toggle').disabled=!config.closed||scanning;}
  if(e.target.id==='slow-toggle')changeConfig('slowEnabled',e.target.checked);
  if(e.target.id==='polarity')changeConfig('polarity',Number(e.target.value));
});
$('#pdh-import').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  try{if(file.size>100000)throw new Error('配置文件不能大于 100 KB');const parsed=JSON.parse(await file.text());if(parsed.schema!=='atom-studio/pdh-v1')throw new Error('请选择 PDH 页面导出的配置文件');const next=validatePDH(parsed.parameters);pauseSimulation();scanning=false;config=next;preset='custom';refreshCurve();resetState();renderControls();syncBenchMode();renderReadouts();drawPlots();saveConfig();toast('PDH 配置已导入');}
  catch(err){toast(err instanceof SyntaxError?'JSON 格式有误，原配置已保留':err.message,true);}e.target.value='';
});

$('#pdh-bench').addEventListener('pointerdown',e=>{
  const el=e.target.closest('[data-module]');if(!el||e.button!==0)return;
  const key=el.dataset.module;benchDrag={key,startX:e.clientX,startY:e.clientY,x:positions[key].x,y:positions[key].y,moved:false};el.setPointerCapture(e.pointerId);selectModule(key,false);
});
document.addEventListener('pointermove',e=>{
  if(!benchDrag)return;
  const dx=e.clientX-benchDrag.startX,dy=e.clientY-benchDrag.startY;
  if(Math.abs(dx)+Math.abs(dy)<5&&!benchDrag.moved)return;
  benchDrag.moved=true;customLayout=true;
  const p=positions[benchDrag.key],el=$(`[data-module="${benchDrag.key}"]`);
  p.x=clamp(benchDrag.x+dx,8,$('#pdh-bench').clientWidth-134);p.y=clamp(benchDrag.y+dy,32,$('#pdh-bench').clientHeight-80);
  el.style.left=`${p.x}px`;el.style.top=`${p.y}px`;el.classList.add('dragging');drawWires();
});
document.addEventListener('pointerup',()=>{if(!benchDrag)return;const {key,moved}=benchDrag;$(`[data-module="${key}"]`)?.classList.remove('dragging');benchDrag=null;if(!moved)selectModule(key);});
document.addEventListener('pointercancel',()=>{if(benchDrag)$(`[data-module="${benchDrag.key}"]`)?.classList.remove('dragging');benchDrag=null;});
document.addEventListener('keydown',e=>{
  const node=e.target.closest('[data-module]');
  if(node&&e.key.startsWith('Arrow')){e.preventDefault();const p=positions[node.dataset.module],d=e.shiftKey?24:8;customLayout=true;p.x=clamp(p.x+(e.key==='ArrowRight'?d:e.key==='ArrowLeft'?-d:0),8,$('#pdh-bench').clientWidth-134);p.y=clamp(p.y+(e.key==='ArrowDown'?d:e.key==='ArrowUp'?-d:0),32,$('#pdh-bench').clientHeight-80);node.style.left=`${p.x}px`;node.style.top=`${p.y}px`;drawWires();}
});
$('#frequency-plot').addEventListener('pointermove',e=>{
  if(!plotGeometry)return;const r=e.target.getBoundingClientRect(),g=plotGeometry,px=e.clientX-r.left;
  if(px<g.m.left||px>g.w-g.m.right){$('#frequency-tooltip').style.display='none';return;}
  const detuning=(px-g.m.left)/g.pw*2*span-span,sig=opticalSignal(detuning,prepared,demodPhase()),tip=$('#frequency-tooltip');
  tip.textContent=`Δ ${signed(detuning,1)} kHz · ε ${signed(sig.error,3)} · ${isYbMode()?'反射':'透射'} ${fmt((isYbMode()?sig.reflection:sig.transmission)*100,2)}%`+(transmissionMonitor()?' · 透射 '+fmt(sig.transmission*100,2)+'%':'');tip.style.display='block';tip.style.left=`${Math.max(2,Math.min(px-100,r.width-tip.offsetWidth-2))}px`;tip.style.top='7px';
});
$('#frequency-plot').addEventListener('pointerleave',()=>$('#frequency-tooltip').style.display='none');
$('#frequency-plot').addEventListener('click',e=>{
  if(!plotGeometry)return;const r=e.target.getBoundingClientRect(),g=plotGeometry,x=e.clientX-r.left;if(x<g.m.left||x>g.w-g.m.right)return;
  const resume=playing;pauseSimulation();scanning=false;config.offset=Number(clamp((x-g.m.left)/g.pw*2*span-span,...pdhOffsetLimits(config)).toFixed(2));preset='custom';resetState();renderControls();drawWires();renderReadouts();drawPlots();saveConfig();if(resume)startSimulation();toast(`已设置自由失谐 ${signed(config.offset)} kHz`);
});
$('#pdh-modal').addEventListener('click',e=>{if(e.target===$('#pdh-modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pauseSimulation();});
window.addEventListener('pagehide',()=>{try{localStorage.setItem(STORAGE,JSON.stringify(config));}catch{}});
const pdhBench = $('#pdh-bench');
let previousBenchWidth=pdhBench.clientWidth, previousBenchHeight=pdhBench.clientHeight;
const pdhResizeObserver=new ResizeObserver(entries=>{
  for(const {target,contentRect} of entries){
    if(!contentRect.width || !contentRect.height)continue;
    if(target===pdhBench){
      const w=target.clientWidth,h=target.clientHeight;
      if(w===previousBenchWidth && h===previousBenchHeight)continue;
      if(customLayout && previousBenchWidth && previousBenchHeight){
        for(const p of Object.values(positions)){
          p.x=8+(p.x-8)*(w-142)/(previousBenchWidth-142);
          p.y=32+(p.y-32)*(h-112)/(previousBenchHeight-112);
        }
      }else arrangeBench();
      previousBenchWidth=w;previousBenchHeight=h;
      for(const node of $$('.bench-node',pdhBench)){
        const p=positions[node.dataset.module];
        node.style.left=p.x+'px';node.style.top=p.y+'px';
      }
      drawWires();
    }else if(target.id==='frequency-plot')drawFrequency();
    else drawTime();
  }
});
for(const target of [pdhBench,$('#frequency-plot'),$('#time-plot')])pdhResizeObserver.observe(target);

const publishPDH=featurePublisher('pdh');
let snapshotTimer, snapshotDirty=false;
function capturePDH(){
  if(!snapshotDirty)return;
  clearTimeout(snapshotTimer); snapshotDirty=false;
  const rows=$$('[data-field-wrap]').map(el=>{
    const key=el.dataset.fieldWrap,field=pdhFieldInfo(key);
    return [field.name,config[key]+' '+field.unit];
  });
  rows.push(['闭环反馈',config.closed?'开启':'关闭'],['反馈极性',config.polarity]);
  if(isYbMode()){
    for(const readout of $$('#yb-frequency-chain div'))rows.push([readout.firstElementChild.textContent,readout.lastElementChild.textContent]);
    for(const key of dualLoop()?['servo','slow']:['servo'])rows.push([modules[key].name,moduleValue(key)]);
    rows.push(['反射 PD 归一化功率',$('#metric-transmission').textContent+'%']);
    if(transmissionMonitor())rows.push(['独立透射 PD',$('#yb-transmission').textContent],['现场 PID 频响探针',fmt(pidProbeHz)+' Hz · '+$('#pid-response-gain').textContent+' · '+$('#pid-response-phase').textContent]);
  }
  publishPDH({title:isYbMode()?profile().nm+' nm 侧带锁频':'PDH 锁频实验室',stats:[$('#lock-status').textContent,'失谐 '+signed(state.detuning)+' kHz'],rows,plots:[{name:transmissionMonitor()?'鉴频、反射与独立透射 PD':isYbMode()?'鉴频与反射 PD':'鉴频与腔透射',src:stillPlot('#frequency-plot')},{name:'锁定时域',src:stillPlot('#time-plot')}]});
}
function queuePDHSnapshot(){snapshotDirty=true;clearTimeout(snapshotTimer);snapshotTimer=setTimeout(capturePDH,200);}
document.addEventListener('click',e=>{if(e.target.closest('[data-action=play],[data-action=reset],[data-action=scan],[data-action=step],[data-view]'))queuePDHSnapshot();});
window.addEventListener('pagehide',()=>{if(state.t>0)snapshotDirty=true;capturePDH();});
refreshCurve();renderControls();syncBenchMode();appendTrace();renderReadouts();drawPlots();
if(storageWarning)toast('未能读取本地配置，已载入默认虚拟实验',true);

