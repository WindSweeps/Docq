import { mountDock } from './dock.js';
import {inStudioWorkspace} from './dock-child.js';
import {featurePublisher,stillPlot} from './hub-store.js';
import { PDH_DEFAULTS, PDH_LIMITS, PDH_DT, ACTUATOR_LIMIT, clamp, validatePDH, preparePDH, opticalSignal, discriminatorSlope, samplePDH, sidebandPowers, createPDHState, stepPDH, pdhStatus, beatFrequencyHz } from './pdh-model.js';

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
let prepared=preparePDH(config),state=createPDHState(config),playing=false,scanning=false,spectralView='near',preset=Object.keys(PDH_DEFAULTS).every(k=>config[k]===PDH_DEFAULTS[k])?'dual':'custom';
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
        <div class="pdh-metric"><div class="metric-caption"><i class="dot" style="color:#a0e7c7"></i>当前频率失谐</div><div class="metric-reading"><output id="metric-detuning">+150.0</output><small>kHz</small></div><div class="metric-note">Δν = νlaser − νcavity</div></div>
        <div class="pdh-metric"><div class="metric-caption"><i class="dot" style="color:#b6a3e0"></i>解调误差信号</div><div class="metric-reading"><output id="metric-error">0.000</output><small>a.u.</small></div><div class="metric-note">Mixer → LPF</div></div>
        <div class="pdh-metric"><div class="metric-caption"><i class="dot" style="color:#8bb9e8"></i>腔透射功率</div><div class="metric-reading"><output id="metric-transmission">0.0</output><small>%</small></div><div class="metric-note">含边带 / 入射总功率</div></div>
        <div class="pdh-metric"><div class="metric-caption"><i class="dot" style="color:#e5bd80"></i>频率反馈修正</div><div class="metric-reading"><output id="metric-control">0.0</output><small>kHz</small></div><div class="metric-note">虚拟执行器 ±2 MHz</div></div>
      </section>
      <section class="pdh-card" id="pdh-bench-panel">
        <div class="pdh-card-head"><div class="pdh-legend"><span class="legend-item"><i class="legend-line" style="--trace:#e5a38f"></i>光信号</span><span class="legend-item"><i class="legend-line dashed" style="--trace:#88b7ec"></i>驱动 / 探测</span><span class="legend-item"><i class="legend-line dashed" style="--trace:#e9bd71"></i>本振</span><span class="legend-item"><i class="legend-line dashed" style="--trace:#8dd9b3"></i>反馈</span></div><button class="icon-btn" data-action="layout" aria-label="复位模块布局" title="复位模块布局">${icon('grid')}</button></div>
        <div class="bench-scroll"><div class="pdh-bench" id="pdh-bench" aria-label="可拖动的虚拟 PDH 光路"><svg class="bench-wires" id="bench-wires" aria-hidden="true"></svg><div class="bench-top-note">拖动模块调整布局 · 点击模块定位参数</div><div id="bench-nodes"></div></div></div>
        <div class="rf-readouts">
          <div><strong>RF1 → EOM</strong><output id="rf-sidebands"></output></div>
          <div><strong>RF2 → 混频器 LO</strong><output id="rf-beat"></output></div>
        </div>
        <div class="bench-footer"><span id="bench-selection">RF1 驱动源 · 点击模块可设置 EOM 的射频驱动频率</span><button class="btn ghost" data-action="step">${icon('pulse')}注入扰动 +200 kHz</button></div>
      </section>
        <article class="pdh-card"><div class="pdh-card-head"><div class="plot-controls" aria-label="频率显示范围"><button data-view="near" class="active" aria-pressed="true">共振附近</button><button data-view="wide" aria-pressed="false">载波与边带</button></div></div><div class="plot-legend"><span class="legend-item"><i class="legend-line" style="--trace:#a0e7c7"></i>瞬时误差（低通前）/ a.u.</span><span class="legend-item"><i class="legend-line" style="--trace:#8bb9e8"></i>透射 / %</span></div><div class="plot-wrap"><canvas id="frequency-plot" role="img" aria-label="PDH 误差与腔透射随频率失谐变化，点击可设置自由失谐"></canvas><div class="plot-tooltip" id="frequency-tooltip"></div></div><div class="plot-foot"><span>点击曲线设置自由失谐</span><output id="slope-value">斜率 —</output></div></article>
        <article class="pdh-card"><div class="pdh-card-head"><span class="subtle mono" id="clock-label">t = 0.00 s</span></div><div class="plot-legend"><span class="legend-item"><i class="legend-line" style="--trace:#a0e7c7"></i>残余失谐</span><span class="legend-item"><i class="legend-line" style="--trace:#e5bd80"></i>反馈修正</span><span class="subtle">kHz</span></div><div class="plot-wrap"><canvas id="time-plot" role="img" aria-label="最近 8 秒的模拟残余失谐与反馈修正"></canvas></div><div class="plot-foot"><span>最近 8 s · 示意时间</span><output id="rms-value">失谐 RMS —</output></div></article>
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
function control(key) {
  const f=fieldInfo[key],[min,max]=PDH_LIMITS[key],sliderMin=key==='offset'?-span:min,sliderMax=key==='offset'?span:max;
  return `<div class="pdh-field" data-field-wrap="${key}"><div class="pdh-field-top"><label class="pdh-field-name" for="field-${key}" title="${f.tip||f.name}">${f.name}<span class="pdh-field-unit">${f.unit?' / '+f.unit:''}</span></label><input class="pdh-value-input" id="field-${key}" data-key="${key}" type="number" min="${min}" max="${max}" step="${f.step}" value="${config[key]}" aria-label="${f.name}"></div><input type="range" data-key="${key}" min="${sliderMin}" max="${sliderMax}" step="${f.step}" value="${clamp(config[key],sliderMin,sliderMax)}" aria-label="滑动调节${f.name}"><div class="pdh-field-foot"><span>${fmt(sliderMin)}</span><span>${fmt(sliderMax)}</span></div></div>`;
}
function renderControls() {
  $('#controls-body').innerHTML=`<label class="field"><span class="field-label">实验场景</span><select id="preset" aria-label="实验场景"><option value="dual">双独立时钟</option><option value="standard">等频锁定（相对钟差为零）</option><option value="reverse">解调相位反转</option><option value="delay">高增益与延迟</option><option value="nomod">关闭相位调制</option><option value="custom">自定义参数</option></select></label>
    <section class="control-group"><h2 class="control-group-title">RF1 · EOM 驱动</h2>${control('modulation')}${control('beta')}<p class="pdh-control-note">β 是光相位摆动的峰值。RF1 频率决定边带间距，驱动电压幅度决定 β。</p></section>
    <section class="control-group"><h2 class="control-group-title">RF2 · 混频本振</h2>${['loFrequency','clockPpm','phase'].map(control).join('')}<p class="pdh-control-note">两台源各用自己的时钟。相对钟差折算到 RF2 输出，差频使解调相位持续转动。</p></section>
    <section class="control-group"><h2 class="control-group-title">激光与参考腔</h2>${control('offset')}${control('linewidth')}</section>
    <section class="control-group"><h2 class="control-group-title">闭环反馈</h2><div class="pdh-feedback-switch"><label>启用 PI 反馈<input id="loop-toggle" class="switch" type="checkbox" ${config.closed?'checked':''} ${scanning?'disabled':''} aria-label="启用 PI 反馈"></label><small>${scanning?'扫频期间暂时旁路反馈':'80 Hz 检测低通 · 20 ms 执行器'}</small></div>${['kp','ki','delay'].map(control).join('')}<label class="field"><span class="field-label">反馈极性</span><select id="polarity" aria-label="反馈极性"><option value="1">负向校正（默认）</option><option value="-1">反转校正方向</option></select></label></section>
    <section class="control-group"><h2 class="control-group-title">外部扰动</h2>${control('noise')}<p class="pdh-control-note">噪声为相关时间 35 ms 的虚拟频率噪声。可注入阶跃，观察反馈恢复。</p></section>
    <div class="pdh-controls-bottom">${button('export-config','download','导出配置','btn ghost')}${button('import-config','sliders','导入配置','btn ghost')}</div><p class="pdh-control-note">模型与时间尺度用于交互演示。<button data-action="model" style="color:var(--mint);padding:0">查看模型说明 ↗</button></p>`;
  $('#preset').value=preset;$('#polarity').value=String(config.polarity);
}

const modules={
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
function demodPhase() {
  return prepared.phase + state.phaseSlipRad;
}
function phaseDegrees() {
  const degrees = demodPhase() * 180 / Math.PI;
  return ((degrees + 180) % 360 + 360) % 360 - 180;
}
function moduleValue(key) {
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
  const columnStep=((bench.clientWidth||620)-48-126)/3;
  const rowStep=((bench.clientHeight||344)-128)/2;
  const rows = [
    ['laser', 'eom', 'splitter', 'cavity'],
    [null, 'drive', 'lo', 'detector'],
    ['servo', null, 'mixer']
  ];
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
  const left=k=>[p[k].x,p[k].y+36],right=k=>[p[k].x+126,p[k].y+36],top=k=>[p[k].x+63,p[k].y],bottom=k=>[p[k].x+63,p[k].y+72];
  const curve=(a,b)=>`M${a} C${(a[0]+b[0])/2},${a[1]} ${(a[0]+b[0])/2},${b[1]} ${b}`;
  const vertical=(a,b)=>`M${a} C${a[0]},${(a[1]+b[1])/2} ${b[0]},${(a[1]+b[1])/2} ${b}`;
  const link=(d,kind,marker)=>`<path class="bench-wire ${kind}" d="${d}" marker-end="url(#pdh-arrow-${marker})"/>`;
  let wires=`<defs>${[['optical','#e5a38f'],['rf','#88b7ec'],['lo','#e5bd80'],['feedback','#8dd9b3']].map(([id,color])=>`<marker id="pdh-arrow-${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M1 1 7 4 1 7" fill="none" stroke="${color}" stroke-width="1.2"/></marker>`).join('')}</defs>`;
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
  span=spectralView==='near'?config.linewidth*5:Math.max(config.modulation*1300,config.linewidth*5);
  curve=samplePDH(prepared,span);
  const firstOrder = prepared.orders.find(order => order.n === 1);
  const fraction = firstOrder.j ** 2;
  $('#rf-sidebands').textContent = config.beta === 0
    ? 'β = 0，仅有光学载波'
    : `一阶边带 ν₀ ± ${fmt(config.modulation,6)} MHz · 每条占总光功率 ${fmt(fraction*100,4)}%`;
}
function resetState() {state=createPDHState(config);trace=[];markers=[];steps=0;remainder=0;appendTrace();}
function appendTrace() {
  trace.push({t:state.t,detuning:state.detuning,error:state.signal.error,control:state.actuator,transmission:state.signal.transmission,closed:config.closed&&!scanning,locked:state.locked,filteredError:state.filteredError,beatHz:beatFrequencyHz(config),phaseDeg:phaseDegrees()});
  if(trace.length>3000)trace.splice(0,trace.length-3000);
}
function changeConfig(key,value) {
  config[key]=value;preset='custom';$('#preset').value='custom';
  $$(`[data-key="${key}"]`).forEach(el=>{if(el!==document.activeElement)el.value=value;el.removeAttribute('aria-invalid');});
  refreshCurve();
  if(state.t===0)state=createPDHState(config);else state.signal=opticalSignal(state.detuning,prepared,demodPhase());
  syncOffsetRange();
  saveConfig();drawWires();renderReadouts();drawPlots();
}
function syncOffsetRange() {
  const input=$('input[type=range][data-key=offset]');if(!input)return;input.min=-span;input.max=span;input.value=clamp(config.offset,-span,span);
  const foot=input.nextElementSibling;foot.firstElementChild.textContent=fmt(-span);foot.lastElementChild.textContent=fmt(span);
}

function renderReadouts() {
  latestStatus=pdhStatus(state,config,prepared,playing,scanning);
  $('#lock-status').dataset.tone=latestStatus.tone;$('#lock-status').innerHTML=`<i class="dot"></i>${latestStatus.name}`;
  $('#metric-detuning').textContent=signed(state.detuning,1);$('#metric-error').textContent=signed(state.filteredError,3);
  $('#rf-beat').textContent=`差频 f₂ − f₁ = ${signed(beatFrequencyHz(config),5)} Hz · 解调相位 ${signed(phaseDegrees(),1)}°`;
  $('#metric-transmission').textContent=fmt(state.signal.transmission*100,1);$('#metric-control').textContent=signed(state.actuator,1);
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
  const diagnostic={
    beat:['两台射频源有差频','独立时钟使解调相位随时间变化，误差斜率也会转动。调整 RF2 的设定频率或相对钟差可比较变化速度。','warn'],
    paused:[state.t?'模拟已暂停':'双射频源已就绪',beatFrequencyHz(config)!==0?'开始模拟后可观察相对相位漂移，以及鉴频斜率随之变化。':'开始模拟后观察反馈如何校正失谐。点击“扫频预览”可先寻找中心共振。',''],
    scan:['正在扫描腔响应','反馈已暂时旁路。切换“载波与边带”查看侧带零点；点击曲线可以选定新的自由失谐。',''],
    open:['当前为开环运行','启用左侧 PI 反馈，观察残余失谐和反馈修正的变化。','warn'],
    weak:['鉴频信号不足','调制深度过小或解调相位接近正交，都会减小零点斜率。可恢复 β = 0.30、φ = 0° 再观察。','warn'],
    positive:['反馈方向与鉴频斜率不匹配','相位反转会改变误差信号方向。调整解调相位或反转反馈极性，观察闭环是否恢复。','error'],
    saturated:['虚拟执行器已到达修正限幅','当前修正范围为 ±2 MHz。减小自由失谐或扰动，再观察是否能够捕获中心共振。','error'],
    locked:['已捕获中心共振','残余失谐连续 200 ms 小于腔线宽的 5%。注入 +200 kHz 阶跃，观察反馈的恢复过程。',''],
    capture:['正在捕获中心共振','反馈以误差信号为依据调整频率。若持续振荡，可尝试降低增益或减小反馈延迟。','warn']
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
  const ymax=Math.max(.05,...curve.map(p=>Math.hypot(p.i,p.q)))*1.2;
  const isMHz=span>=2000;
  const g=drawGrid(ctx,w,h,-span,span,-ymax,ymax,x=>fmt(x/(isMHz?1000:1),2),y=>fmt(y,2),true),{X,Y,m,ph}=g;
  plotGeometry={...g,w,h,span};
  ctx.fillStyle='#a0e7c708';ctx.fillRect(X(-config.linewidth/2),m.top,X(config.linewidth/2)-X(-config.linewidth/2),ph);
  ctx.strokeStyle='#738d7e';ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(X(0),m.top);ctx.lineTo(X(0),h-m.bottom);ctx.moveTo(m.left,Y(0));ctx.lineTo(w-m.right,Y(0));ctx.stroke();ctx.setLineDash([]);
  ctx.save();ctx.beginPath();ctx.rect(m.left,m.top,g.pw,ph);ctx.clip();
  line(ctx,curve.map(p=>({x:p.x,y:p.transmission})),X,v=>m.top+(1-v)*ph,'#8bb9e8');
  line(ctx,errorPoints,X,Y,'#a0e7c7');
  if(Math.abs(state.detuning)<=span){const x=X(state.detuning),y=Y(state.signal.error);ctx.setLineDash([3,4]);ctx.strokeStyle='#e5bd8077';ctx.beginPath();ctx.moveTo(x,m.top);ctx.lineTo(x,h-m.bottom);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#d7fbe5';ctx.beginPath();ctx.arc(x,y,3.5,0,2*Math.PI);ctx.fill();}
  ctx.restore();
  ctx.fillStyle='#7598b6';ctx.textAlign='left';ctx.fillText('100',w-m.right+7,m.top);ctx.fillText('0',w-m.right+7,m.top+ph);
  ctx.textAlign='center';ctx.fillStyle='#8ca0aa';ctx.fillText(`频率失谐 Δν / ${isMHz?'MHz':'kHz'}`,m.left+g.pw/2,h-6);
}
function drawTime() {
  if(!$('#time-plot').clientWidth)return;
  const {ctx,w,h}=canvasContext('#time-plot');
  const end=Math.max(8,state.t),start=Math.max(0,end-8),points=trace.filter(p=>p.t>=start),values=points.flatMap(p=>[Math.abs(p.detuning),Math.abs(p.control)]);
  const extent=Math.max(50,...values)*1.2;
  const g=drawGrid(ctx,w,h,start,end,-extent,extent,x=>fmt(x,1),y=>fmt(y,0)),{X,Y,m,pw,ph}=g;
  ctx.fillStyle='#a0e7c708';ctx.fillRect(m.left,Y(config.linewidth*.05),pw,Y(-config.linewidth*.05)-Y(config.linewidth*.05));
  ctx.save();ctx.beginPath();ctx.rect(m.left,m.top,pw,ph);ctx.clip();
  ctx.setLineDash([3,4]);ctx.strokeStyle='#6a8475';ctx.beginPath();ctx.moveTo(m.left,Y(0));ctx.lineTo(w-m.right,Y(0));ctx.stroke();ctx.setLineDash([]);
  line(ctx,points.map(p=>({x:p.t,y:p.detuning})),X,Y,'#a0e7c7');
  line(ctx,points.map(p=>({x:p.t,y:p.control})),X,Y,'#e5bd80');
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
  if(scanning){scanning=false;config.offset=clamp(state.detuning,...PDH_LIMITS.offset);preset='custom';pauseSimulation();resetState();saveConfig();}
  else{scanning=true;state.integral=0;state.actuator=0;markers.push({t:state.t,label:'scan'});startSimulation();}
  renderControls();drawWires();renderReadouts();drawPlots();
}
function loadPreset(name) {
  pauseSimulation();scanning=false;preset=name;config={...PDH_DEFAULTS};
  if(name!=='dual')config.clockPpm=0;
  if(name==='reverse')config.phase=180;
  if(name==='delay'){config.kp=3.5;config.ki=65;config.delay=50;}
  if(name==='nomod')config.beta=0;
  refreshCurve();resetState();renderControls();drawWires();renderReadouts();drawPlots();saveConfig();toast('场景已载入，点击开始模拟');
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
  const header = ['time_s', 'detuning_kHz', 'error_au', 'correction_kHz',
    'transmission_fraction', 'feedback_enabled', 'locked', 'filtered_error_au',
    'beat_hz', 'demod_phase_deg'].join(',');
  const rows = trace.map(p => [
    p.t.toFixed(5), p.detuning.toFixed(6), p.error.toFixed(8), p.control.toFixed(6),
    p.transmission.toFixed(8), Number(p.closed), Number(p.locked),
    p.filteredError.toFixed(8), p.beatHz.toFixed(8), p.phaseDeg.toFixed(6)
  ].join(','));
  download([header, ...rows].join('\r\n'), 'text/csv;charset=utf-8', 'PDH-simulation.csv');
  toast('已导出最近最多 30 秒的模拟数据');
}

const actions={
  play:()=>playing?pauseSimulation():startSimulation(),scan:toggleScan,
  reset:()=>{pauseSimulation();scanning=false;resetState();renderControls();drawWires();renderReadouts();drawPlots();toast('已复位模拟，保留当前参数');},
  step:()=>{if(scanning){toast('请先停止扫频再注入扰动');return;}state.stepOffset+=200;state.hold=0;state.locked=false;markers.push({t:state.t,label:'+200 kHz'});if(markers.length>50)markers.shift();if(!playing)startSimulation();toast('已注入持续频率阶跃 +200 kHz');},
  controls:showParameters,
  layout:()=>{customLayout=false;arrangeBench();renderBench();toast('模块布局已复位');},
  model:showModel,'close-modal':()=>$('#pdh-modal').close(),'export-trace':exportTrace,
  'export-config':()=>{download(JSON.stringify({schema:'atom-studio/pdh-v1',parameters:config},null,2),'application/json','PDH-config.json');toast('PDH 参数配置已导出');},
  'import-config':()=>$('#pdh-import').click()
};
document.addEventListener('click',e=>{
  const action=e.target.closest('[data-action]');if(action){actions[action.dataset.action]?.();return;}
  const view=e.target.closest('[data-view]');if(view){spectralView=view.dataset.view;$$('[data-view]').forEach(b=>{b.classList.toggle('active',b===view);b.setAttribute('aria-pressed',String(b===view));});refreshCurve();syncOffsetRange();drawFrequency();return;}
  const module=e.target.closest('[data-module]');if(module&&e.detail===0)selectModule(module.dataset.module);
});
document.addEventListener('input',e=>{
  const key=e.target.dataset.key;if(!key)return;
  const value=Number(e.target.value),[min,max]=PDH_LIMITS[key];
  if(e.target.value===''||!Number.isFinite(value)||value<min||value>max){e.target.setAttribute('aria-invalid','true');return;}
  changeConfig(key,value);
});
document.addEventListener('change',e=>{
  if(e.target.dataset.key&&e.target.getAttribute('aria-invalid')==='true'){e.target.value=config[e.target.dataset.key];e.target.removeAttribute('aria-invalid');toast('数值超出范围，已恢复上一个有效值',true);}
  if(e.target.id==='preset'&&e.target.value!=='custom')loadPreset(e.target.value);
  if(e.target.id==='loop-toggle'){changeConfig('closed',e.target.checked);state.hold=0;state.locked=false;}
  if(e.target.id==='polarity')changeConfig('polarity',Number(e.target.value));
});
$('#pdh-import').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  try{if(file.size>100000)throw new Error('配置文件不能大于 100 KB');const parsed=JSON.parse(await file.text());if(parsed.schema!=='atom-studio/pdh-v1')throw new Error('请选择 PDH 页面导出的配置文件');const next=validatePDH(parsed.parameters);pauseSimulation();scanning=false;config=next;preset='custom';refreshCurve();resetState();renderControls();drawWires();renderReadouts();drawPlots();saveConfig();toast('PDH 配置已导入');}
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
  tip.textContent=`Δ ${signed(detuning,1)} kHz · ε ${signed(sig.error,3)}`;tip.style.display='block';tip.style.left=`${clamp(px-100,4,r.width-230)}px`;tip.style.top='7px';
});
$('#frequency-plot').addEventListener('pointerleave',()=>$('#frequency-tooltip').style.display='none');
$('#frequency-plot').addEventListener('click',e=>{
  if(!plotGeometry)return;const r=e.target.getBoundingClientRect(),g=plotGeometry,x=e.clientX-r.left;if(x<g.m.left||x>g.w-g.m.right)return;
  const resume=playing;pauseSimulation();scanning=false;config.offset=Number(clamp((x-g.m.left)/g.pw*2*span-span,...PDH_LIMITS.offset).toFixed(2));preset='custom';resetState();renderControls();drawWires();renderReadouts();drawPlots();saveConfig();if(resume)startSimulation();toast(`已设置自由失谐 ${signed(config.offset)} kHz`);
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
  publishPDH({title:'PDH 锁频实验室',stats:[$('#lock-status').textContent,'失谐 '+signed(state.detuning)+' kHz'],rows:Object.entries(fieldInfo).map(([k,f])=>[f.name,config[k]+' '+f.unit]).concat([['闭环反馈',config.closed?'开启':'关闭'],['反馈极性',config.polarity]]),plots:[{name:'鉴频与腔透射',src:stillPlot('#frequency-plot')},{name:'锁定时域',src:stillPlot('#time-plot')}]});
}
function queuePDHSnapshot(){snapshotDirty=true;clearTimeout(snapshotTimer);snapshotTimer=setTimeout(capturePDH,200);}
document.addEventListener('click',e=>{if(e.target.closest('[data-action=play],[data-action=reset],[data-action=scan],[data-action=step],[data-view]'))queuePDHSnapshot();});
window.addEventListener('pagehide',()=>{if(state.t>0)snapshotDirty=true;capturePDH();});
refreshCurve();renderControls();arrangeBench();renderBench();appendTrace();renderReadouts();drawPlots();
if(storageWarning)toast('未能读取本地配置，已载入默认虚拟实验',true);

