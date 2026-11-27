import {featurePublisher} from './hub-store.js';
import {mountDock} from './dock.js';
import {inStudioWorkspace} from './dock-child.js';
import {sequenceSnapshot} from './sequence-snapshot.js';
import { CHANNELS, TYPES, SCHEMA, clone, demoProject, makeNode, schedule, connect, removeNode, conflicts, validateProject, formatTime } from './core.js';

const $ = (q,scope=document)=>scope.querySelector(q);
const $$ = (q,scope=document)=>[...scope.querySelectorAll(q)];
const esc = value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
 atom:'<ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-45 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(45 12 12)"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
 grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
 flow:'<rect x="3" y="3" width="6" height="6" rx="1.5"/><rect x="15" y="15" width="6" height="6" rx="1.5"/><path d="M6 9v9h9M9 6h9v9"/>',
 layers:'<path d="m12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
 chart:'<path d="M4 3v17h17M7 14l4-5 4 3 5-7"/>',
 device:'<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>',
 help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2l-1.5 1v2m0 2.5v.5"/>',
 settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3" fill="var(--panel)"/><circle cx="15" cy="17" r="3" fill="var(--panel)"/>',
 folder:'<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v10H3Z"/>',
 chevron:'<path d="m9 5 7 7-7 7"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 save:'<path d="M5 3h12l4 4v14H3V3h2Z"/><path d="M7 3v6h10V3M7 21v-8h10v8"/>',
 upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6"/>',
 download:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',
 play:'<path d="m8 4 12 8-12 8Z" fill="currentColor" stroke="none"/>',
 stop:'<rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" stroke="none"/>',
 pause:'<path d="M8 5v14M16 5v14" stroke-width="4"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 minus:'<path d="M5 12h14"/>',
 grip:'<circle cx="8" cy="5" r=".8"/><circle cx="16" cy="5" r=".8"/><circle cx="8" cy="12" r=".8"/><circle cx="16" cy="12" r=".8"/><circle cx="8" cy="19" r=".8"/><circle cx="16" cy="19" r=".8"/>',
 focus:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 12h10m-5-5v10"/>',
 snow:'<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-1-1-4M20 14l-4 1 1 4M7 19l1-4-4-1M17 5l-1 4 4 1"/>',
 orbit:'<circle cx="12" cy="12" r="3"/><path d="M7 3a10 10 0 0 1 14 9M3 12a10 10 0 0 0 14 9M16 3l-1 4 4 1M8 21l1-4-4-1"/>',
 camera:'<rect x="3" y="6" width="18" height="14" rx="2"/><path d="m8 6 2-3h4l2 3"/><circle cx="12" cy="13" r="4"/>',
 laser:'<path d="m3 21 7-7M10 14l3-8 5 5-8 3Zm4-11 1-2m6 9 2-1M19 5l3-3M2 12h3m7 8v3"/>',
 magnet:'<path d="M5 4v9a7 7 0 0 0 14 0V4h-5v9a2 2 0 0 1-4 0V4H5Zm0 5h5m4 0h5"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
 undo:'<path d="M9 5 4 10l5 5M4 10h10a6 6 0 0 1 6 6v3"/>',
 redo:'<path d="m15 5 5 5-5 5m5-5H10a6 6 0 0 0-6 6v3"/>',
 fit:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
 timeline:'<path d="M3 5h18M3 12h18M3 19h18"/><path d="M6 2v6m10 1v6M9 16v6" stroke-width="3"/>',
 more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
 trash:'<path d="M4 6h16M9 3h6l1 3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 panel:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
 shield:'<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8 12 3 3 5-6"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
 up:'<path d="m6 15 6-6 6 6"/>',
 down:'<path d="m6 9 6 6 6-6"/>',
 reset:'<path d="M3 10a9 9 0 1 1 1 7M3 4v6h6"/>',
 hand:'<path d="M8 12V6a2 2 0 0 1 4 0v6-9a2 2 0 0 1 4 0v9-6a2 2 0 0 1 4 0v9c0 5-3 7-7 7-3 0-4-1-6-3l-4-6a2 2 0 0 1 3-2l2 2Z"/>',
 link:'<path d="m9 15 6-6M7 17l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M17 7l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" transform="translate(2 0) scale(.85 1)"/>'
};
function icon(name,cls='') { return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||paths.atom}</svg>`; }
function ib(name,action,title,extra='') { return `<button class="icon-btn ${extra}" data-action="${action}" title="${title}" aria-label="${title}">${icon(name)}</button>`; }

const KEY='atom-studio-project-v1';
let project=demoProject(), loadError='';
try { const saved=localStorage.getItem(KEY); if(saved) project=validateProject(JSON.parse(saved)); }
catch { loadError='本地数据无法读取，已载入示例。原缓存未被覆盖。'; }
try { const transferred=new URLSearchParams(location.hash.slice(1)).get('project');if(transferred){project=validateProject(JSON.parse(transferred));try{localStorage.setItem(KEY,JSON.stringify(project));}catch{}window.history.replaceState(null,'',location.pathname+location.search);} }
catch { loadError='传入的实验时序无效，已保留原有实验。'; }
let selected=project.nodes.some(n=>n.id==='n3')?'n3':project.nodes[0]?.id;
let history=[], future=[], zoom=1, pan={x:0,y:0}, filter='all', query='', inspectorTab='params';
let connecting=null, drag=null, playing=false, progress=0, frame=null, lastFrame=0, runTime=0, saveTimer=null, toastTimer=null, saveFailed=false;
let realTime=false, snap=true, runLog=[];
try { const v=JSON.parse(localStorage.getItem('atom-studio-runs')||'[]'); if(Array.isArray(v)) runLog=v.filter(r=>r&&typeof r.name==='string'&&Number.isFinite(r.total)&&typeof r.date==='string'&&Number.isFinite(r.count)).slice(0,30); } catch {}
let currentSchedule=schedule(project), timelineBounds=[];
let nextWorkspaceProject=null;
const current=()=>project.nodes.find(n=>n.id===selected);

const publishSequence=featurePublisher('sequence');
$('#app').innerHTML=`
<header class="topbar">
  <a class="brand" style="color:inherit;text-decoration:none" href="./index.html" title="返回实验总览"><svg class="brand-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3">${paths.atom}</svg><span>Atom Studio</span><small>实验总览</small></a>
  <nav class="topnav" aria-label="主导航"><button class="active" data-action="workbench">时序模式</button><a href="./debug.html" data-debug-link>调试模式</a><a href="./pdh.html">PDH 锁频</a><a href="./mot.html">3D MOT</a><button data-action="templates">序列库</button><button data-action="runs">运行记录</button></nav>
  <div class="topbar-right"><span class="badge amber"><i class="dot"></i>虚拟实验室</span>${ib('help','help','使用帮助','optional')}${ib('more','menu','工作台菜单','mobile-only')}<span class="avatar" title="本地工作空间">A</span></div>
</header>
<div class="app-body">
  <nav class="rail" aria-label="工具导航">${ib('flow','workbench','时序模式','active')}${ib('chart','debug','连续调试模式')}${ib('laser','pdh','PDH 锁频实验室')}${ib('layers','templates','序列库')}${ib('chart','runs','运行记录')}${ib('device','devices','通道映射')}<div class="rail-bottom">${ib('settings','settings','工作台设置')}${ib('help','help','使用帮助')}</div></nav>
  <main class="main">
    <section class="projectbar" aria-label="实验项目">
      <div><div class="breadcrumb">${icon('folder')}<span>我的工作空间</span>${icon('chevron')}<span>冷原子实验</span></div><div class="project-title"><h1 id="project-name"></h1><span class="version">v1.0</span>${ib('settings','project','编辑实验名称')}</div></div>
      <div class="project-actions"><button class="btn ghost mobile-only" data-action="library">${icon('plus')}模块</button><span id="save-state" class="save-state">${icon('check')}本地自动保存</span><button class="btn ghost" data-action="import" title="导入实验 JSON">${icon('upload')}<span class="optional">导入</span></button><button class="btn" data-action="export">${icon('download')}导出序列</button><button class="btn primary" id="run-btn" data-action="run">${icon('play')}模拟运行</button><button class="btn danger" id="stop-btn" data-action="stop" hidden title="停止模拟">${icon('stop')}</button></div>
    </section>
    <div class="sequence-dock">
      <aside class="library" aria-label="实验组件库">
        <label class="search">${icon('search')}<input id="search" placeholder="搜索组件…" aria-label="搜索组件"><span class="subtle">/</span></label>
        <div class="library-tabs"><button class="active" data-filter="all">全部</button><button data-filter="stage">实验阶段</button><button data-filter="basic">基础</button><output id="component-count" title="筛选结果数量" aria-label="筛选结果数量"></output></div>
        <div id="components"></div>
        <div class="library-tip">${icon('hand')}<span>拖入画布，构建实验流程<br>也可点击模块直接添加</span></div>
      </aside>
      <section class="editor" aria-label="实验流程编辑器">
        <div class="canvas-toolbar"><div class="view-tabs"><button data-action="timeline" title="展开通道时序">${icon('timeline')}时序视图</button></div><div class="toolbar-actions">${ib('undo','undo','撤销 · Ctrl Z')}${ib('redo','redo','重做 · Ctrl Shift Z')}<span class="toolbar-divider"></span>${ib('grid','arrange','自动整理','optional')}${ib('layers','order','调整执行顺序','optional')}${ib('panel','inspector','参数面板','mobile-only inspector-toggle')}</div></div>
        <div class="canvas-wrap" id="canvas" tabindex="0" aria-label="可拖动画布。拖动模块调整位置，点击输出端口再点击输入端口连线。方向键移动已选模块。">
          <div class="canvas-label"><i class="dot"></i><span>实验流程</span><span id="canvas-count"></span></div>
          <div class="canvas-world" id="world"><svg class="connections" id="connections"></svg><div id="nodes"></div></div>
          <div class="canvas-bottom"><div class="zoom-control">${ib('minus','zoom-out','缩小画布')}<span id="zoom-label">100%</span>${ib('plus','zoom-in','放大画布')}<span class="toolbar-divider"></span>${ib('fit','fit','适应画布 · F')}</div><div><div class="canvas-hint">拖动空白处平移 · 滚轮缩放</div><svg id="minimap" class="minimap" viewBox="0 0 760 450" aria-label="画布缩略图"></svg></div></div>
        </div>
      </section>
        <section class="timeline" aria-label="输出通道时序">
          <div class="timeline-head"><div class="row"><button data-action="flow" title="返回流程画布">${icon('flow')}流程画布</button><span class="badge">5 CH</span></div><div class="row"><button data-action="time-scale" id="scale-btn" title="切换等宽阶段与真实时间比例">${icon('settings')}阶段等宽</button><span class="subtle optional">|</span><span class="mono optional" id="total-time"></span></div></div>
          <div class="timeline-body"><div class="channel-labels" id="channel-labels"></div><div class="timeline-chart" id="timeline-chart"><svg class="timeline-svg" id="timeline-svg" aria-label="实验通道波形图"></svg></div></div>
          <p class="timeline-note">点击阶段查看参数；拖动阶段末端调整持续时间。等宽模式用于查看短脉冲，真实时间模式按实际时长绘制。</p>
        </section>
      <aside class="inspector" id="inspector" aria-label="模块参数"></aside>
      <section class="image-monitor" aria-label="虚拟相机">
        <div class="monitor-img"><canvas id="cloud" width="480" height="220" aria-label="原子云合成示意，不是真实采集数据"></canvas><div class="monitor-overlay"><span>OD · relative</span><div class="bottom"><span>合成示例</span><i class="colorbar"></i></div></div></div>
        <p class="empty-state" hidden>添加实验阶段后可预览原子云</p>
      </section>
    </div>
    <footer class="statusbar"><span class="row state-ok" id="validation-status">${icon('shield')}序列校验通过</span><span class="optional mono" id="status-count"></span><div class="right"><span id="run-status" class="row"><i class="dot"></i>就绪</span><span class="optional">纯前端 · 虚拟实验环境</span><span class="mono" id="status-duration"></span></div></footer>
  </main>
</div>`;

const sequenceDock=mountDock({
  root:$('.sequence-dock'), key:'sequence', resetHost:$('.project-actions'),
  panels:[
    {id:'library',title:'实验组件',element:$('.library')},
    {id:'flow',title:'流程画布',element:$('.editor')},
    {id:'timeline',title:'通道时序',element:$('.timeline')},
    {id:'inspector',title:'模块属性',element:$('#inspector')},
    {id:'camera',title:'虚拟相机',element:$('.image-monitor')}
  ],
  layout:{axis:'row',sizes:[17,61,22],children:[
    'library',
    {axis:'column',sizes:[60,40],children:['flow','timeline']},
    {axis:'column',sizes:[72,28],children:['inspector','camera']}
  ]}
});

function toast(message,error=false) {
  clearTimeout(toastTimer); const el=$('#toast'); el.textContent=message; el.className=`visible${error?' error':''}`;
  toastTimer=setTimeout(()=>el.className='',4200);
}
function checkpoint() { history.push(clone(project)); if(history.length>60) history.shift(); future=[]; }
function persist() {
  clearTimeout(saveTimer);
  $('#save-state').innerHTML=`${icon('clock')}正在保存…`;
  function writeProject(){
    try { localStorage.setItem(KEY,JSON.stringify(project)); saveFailed=false; $('#save-state').innerHTML=`${icon('check')}已保存到本地`; }
    catch { saveFailed=true; $('#save-state').textContent='本地保存失败'; toast('浏览器存储不可用，请导出序列保存工作',true); }
  }
  if(inStudioWorkspace()) writeProject();
  else saveTimer=setTimeout(writeProject,400);
}
function applyWorkspaceProject(){
  if(!nextWorkspaceProject || playing || (progress>0 && progress<1))return;
  project=nextWorkspaceProject;
  nextWorkspaceProject=null;
  selected=project.nodes.some(node=>node.id===selected)?selected:project.nodes[0]?.id;
  history=[]; future=[]; progress=0; runTime=0;
  renderAll(); updateRunControls(); showRunProgress();
}
if(inStudioWorkspace()) window.addEventListener('storage',event=>{
  if(event.key!==KEY || !event.newValue)return;
  if(event.newValue===JSON.stringify(project)){nextWorkspaceProject=null;return;}
  try {nextWorkspaceProject=validateProject(JSON.parse(event.newValue));}
  catch {return;}
  applyWorkspaceProject();
});
function mutate(fn,message) {
  if(playing || progress>0) stopRun(false);
  checkpoint(); fn(); selected=project.nodes.some(n=>n.id===selected)?selected:project.nodes[0]?.id;
  renderAll(); persist(); if(message) toast(message);
}
function undo(redo=false) {
  const source=redo?future:history, target=redo?history:future;
  if(!source.length)return; stopRun(false); target.push(clone(project)); project=source.pop();
  selected=project.nodes.some(n=>n.id===selected)?selected:project.nodes[0]?.id;
  renderAll(); persist(); toast(redo?'已重做':'已撤销');
}

function renderLibrary() {
  const entries=Object.entries(TYPES).filter(([type,t])=>(filter==='all'||(filter==='basic'?t.category==='基础控制':t.category!=='基础控制'))&&(`${t.name} ${t.en}`).toLowerCase().includes(query.toLowerCase()));
  let html=''; for(const cat of ['冷却与俘获','操控与探测','基础控制']) {
    const group=entries.filter(([,t])=>t.category===cat); if(!group.length)continue;
    html+=`<div class="category-label">${cat}<span>${group.length.toString().padStart(2,'0')}</span></div>`;
    html+=group.map(([type,t])=>`<button class="component" draggable="true" data-type="${type}" style="--accent:${t.color}" title="${t.description} · 点击或拖入画布"><span class="component-icon">${icon(t.icon)}</span><span><span class="component-name">${t.name}</span><span class="component-desc">${formatTime(t.duration)} · ${type==='synthnv'?'射频源':type==='imaging'?'TTL 触发':type==='wait'?'全部归零':'阶段模块'}</span></span>${icon('grip','grip')}</button>`).join('');
  }
  $('#components').innerHTML=html||'<div class="empty-state">没有找到组件<br>试试“冷却”或“MOT”</div>';
  $('#component-count').textContent=String(entries.length);
  $$('.library-tabs button').forEach(b=>b.classList.toggle('active',b.dataset.filter===filter));
}
function nodeHTML(n,index) {
  const t=TYPES[n.type], time=currentSchedule.times.get(n.id);
  const primary=n.type==='synthnv'?rfTools[n.params.rfTool]:n.type==='tof'||n.type==='wait'?`t₀ ${formatTime(time.start)}`:n.type==='field'?`${n.params.gradient} G/cm`:`${n.params.detuning} MHz`;
  const rf=n.params;
  const rfSummary={set_frequency:rf.rfMHz+' MHz',set_power_level:'级别 '+rf.rfLevel,set_power_range:rf.rfHigh?'高档':'低档',set_output:rf.rfEnabled?'RF ON':'RF OFF'};
  const secondary=n.type==='synthnv'?esc(rfSummary[rf.rfTool]||rf.rfPort||'USB'):n.type==='imaging'?'CAM trigger':n.type==='tof'?'Free':n.type==='wait'?'Wait':`${n.params.power} → ${n.params.endPower} %`;
  return `<article class="node ${selected===n.id?'selected':''}" data-id="${n.id}" tabindex="0" role="button" aria-label="${index+1} ${esc(n.name)}，${formatTime(n.duration)}，点击编辑参数" style="left:${n.x}px;top:${n.y}px;--accent:${t.color}">
    <button class="port in" data-port="in" data-node="${n.id}" aria-label="${esc(n.name)} 输入端口" title="输入端口：连接上一个阶段"></button>
    <div class="node-head"><span class="node-icon">${icon(t.icon)}</span><span class="node-number">${String(index+1).padStart(2,'0')}</span><button class="node-menu" data-node-action="${n.id}" title="编辑模块参数" aria-label="编辑 ${esc(n.name)} 参数">${icon('more')}</button></div>
    <h3 class="node-name">${esc(n.name)}</h3><div class="node-stats"><span>${primary}</span><span>${secondary}</span></div><div class="node-footer"><span class="row">${icon('clock')}<span class="time">${formatTime(n.duration)}</span></span><span>${n.type==='imaging'?'TRIGGER':n.type==='wait'?'WAIT':'STAGE'}</span></div>
    <button class="port out ${connecting===n.id?'connecting':''}" data-port="out" data-node="${n.id}" aria-label="${esc(n.name)} 输出端口" title="输出端口：拖到下一阶段输入端口，或依次点击连接"></button></article>`;
}
function renderNodes() {
  const order=currentSchedule.ordered;
  $('#nodes').innerHTML=project.nodes.map(n=>nodeHTML(n,order.findIndex(o=>o.id===n.id))).join('');
  let empty=$('.canvas-empty');
  if(!project.nodes.length&&!empty) { const el=document.createElement('div'); el.className='canvas-empty'; el.innerHTML=`${icon('flow')}<h2>从一个实验阶段开始</h2><p>点击组件库中的模块，或拖入此处</p><button class="btn" data-action="templates">选择实验模板</button>`; $('#canvas').append(el); }
  if(project.nodes.length&&empty)empty.remove();
  $('#canvas-count').textContent=`${project.nodes.length} 个模块 · ${project.edges.length} 条连线`;
  renderConnections(); renderMinimap(); updateTransform();
}
function edgePath(a,b) {
  const sx=a.x+204, sy=a.y+73, tx=b.x, ty=b.y+73;
  if(tx>=sx-5) return `M${sx},${sy} C${sx+55},${sy} ${tx-55},${ty} ${tx},${ty}`;
  const bend=Math.max(a.y+178,b.y-25);
  return `M${sx},${sy} H${sx+22} Q${sx+34},${sy} ${sx+34},${sy+12} V${bend-12} Q${sx+34},${bend} ${sx+22},${bend} H${tx-23} Q${tx-35},${bend} ${tx-35},${bend+12} V${ty-12} Q${tx-35},${ty} ${tx-23},${ty} H${tx}`;
}
function renderConnections(temp=null) {
  const map=new Map(project.nodes.map(n=>[n.id,n]));
  $('#connections').innerHTML=`<defs><marker id="arrowhead" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M1 1 7 4 1 7" fill="none" stroke="#8eb6a3" stroke-width="1.2"/></marker></defs>`+project.edges.map(e=>{
    const a=map.get(e.from),b=map.get(e.to); if(!a||!b)return''; const d=edgePath(a,b);
    return `<g><path class="edge-hit" d="${d}" data-from="${e.from}" data-to="${e.to}"><title>点击断开 ${esc(a.name)} → ${esc(b.name)}</title></path><path class="connection-path ${selected===e.from||selected===e.to?'selected':''}" d="${d}" marker-end="url(#arrowhead)"/></g>`;
  }).join('')+(temp?`<path d="${temp}" stroke="#a0e7c7" stroke-width="1.5" stroke-dasharray="5 5" fill="none"/>`:'');
}
function renderMinimap() {
  const maxX=Math.max(760,...project.nodes.map(n=>n.x+224)),maxY=Math.max(450,...project.nodes.map(n=>n.y+168));
  $('#minimap').setAttribute('viewBox',`0 0 ${maxX} ${maxY}`);
  $('#minimap').innerHTML=project.edges.map(e=>{const a=project.nodes.find(n=>n.id===e.from),b=project.nodes.find(n=>n.id===e.to);return`<path d="${edgePath(a,b)}" stroke="#50645d" stroke-width="6" fill="none"/>`;}).join('')+project.nodes.map(n=>`<rect x="${n.x}" y="${n.y}" width="204" height="146" rx="12" fill="${TYPES[n.type].color}22" stroke="${TYPES[n.type].color}" stroke-width="${selected===n.id?6:3}"/>`).join('');
}
function updateTransform() { $('#world').style.transform=`translate(${pan.x}px,${pan.y}px) scale(${zoom})`; $('#zoom-label').textContent=`${Math.round(zoom*100)}%`; }
function fitCanvas() {
  const r=$('#canvas').getBoundingClientRect(); if(!project.nodes.length||!r.width||!r.height)return;
  const minX=Math.min(...project.nodes.map(n=>n.x)),minY=Math.min(...project.nodes.map(n=>n.y));
  const maxX=Math.max(...project.nodes.map(n=>n.x+242)),maxY=Math.max(...project.nodes.map(n=>n.y+152));
  zoom=Math.max(.25,Math.min(1,(r.width-60)/(maxX-minX),(r.height-122)/(maxY-minY)));
  pan={x:Math.round((r.width-(maxX-minX)*zoom)/2-minX*zoom),y:Math.round(52-minY*zoom)}; updateTransform();
}
function changeZoom(delta) {
  const rect=$('#canvas').getBoundingClientRect(),old=zoom;
  zoom=Math.max(.25,Math.min(1.75,zoom+delta));
  pan.x=rect.width/2-(rect.width/2-pan.x)*zoom/old;
  pan.y=rect.height/2-(rect.height/2-pan.y)*zoom/old; updateTransform();
}

function renderTimeline() {
  const chart=$('#timeline-chart'),header=34;
  const width=Math.max(window.innerWidth<=760?460:340,chart.clientWidth||560);
  const row=Math.max(23,Math.min(65,Math.floor((chart.clientHeight-header)/CHANNELS.length)));
  const height=header+row*CHANNELS.length;
  $('#channel-labels').style.setProperty('--channel-height',row+'px');
  const svg=$('#timeline-svg'); svg.setAttribute('viewBox',`0 0 ${width} ${height}`); svg.style.height=`${height}px`;
  $('#channel-labels').innerHTML=CHANNELS.map(c=>`<div class="channel-label"><i class="dot" style="color:${c.color}"></i><span>${c.name}</span><small>${esc(project.mapping[c.id])}</small></div>`).join('');
  const ordered=currentSchedule.ordered;
  const unique=[...new Set([0,...ordered.flatMap(n=>{const t=currentSchedule.times.get(n.id);return[t.start,t.end];})])].sort((a,b)=>a-b);
  const mapTime=time=>{
    if(realTime)return currentSchedule.total?time/currentSchedule.total*(width-2):0;
    if(unique.length<2)return 0;
    for(let i=0;i<unique.length-1;i++)if(time<=unique[i+1]+1e-8)return(i+(time-unique[i])/(unique[i+1]-unique[i]))/(unique.length-1)*(width-2);
    return width-2;
  };
  timelineBounds=ordered.map(n=>{const t=currentSchedule.times.get(n.id);return{id:n.id,x:mapTime(t.start),end:mapTime(t.end),start:t.start,finish:t.end};});
  let html='';
  for(const b of timelineBounds) {
    const n=project.nodes.find(n=>n.id===b.id),w=b.end-b.x;
    html+=`<rect x="${b.x}" y="29" width="${w}" height="${height-29}" fill="${selected===n.id?TYPES[n.type].color+'09':'transparent'}"/><path d="M${b.x} 26V${height}" stroke="#2b383e" stroke-dasharray="2 4"/>`;
    if(w>56)html+=`<text x="${b.x+8}" y="13" class="phase-title">${esc(n.name.replace('偏振梯度冷却','PGC 冷却').replace('MOT 装载','MOT').replace('压缩 MOT','CMOT'))}</text><text x="${b.x+8}" y="27" fill="#6e838c">${formatTime(n.duration)}</text>`;
  }
  CHANNELS.forEach((c,i)=>{
    const top=header+i*row,base=c.id==='detuning'?top+row/2:top+row-5,amp=c.id==='detuning'?(row-10)/2:row-11;
    html+=`<path d="M0 ${base}H${width}" stroke="#26323a" stroke-width="1"/>`;
    for(const b of timelineBounds) {
      const n=project.nodes.find(n=>n.id===b.id),p=n.params;
      let v=c.id==='repump'||c.id==='camera'?(p[c.id]?1:0):c.id==='detuning'?p.detuning/200:p[c.id]/c.max;
      v=Math.min(1,v); const end=c.id==='power'?p.endPower/100:v;
      html+=`<path d="M${b.x} ${base} V${base-v*amp} L${b.end} ${base-end*amp} V${base}" fill="none" stroke="${c.color}" stroke-width="1.5" opacity="${v||end?1:.28}"/><path d="M${b.x} ${base} V${base-v*amp} L${b.end} ${base-end*amp} V${base}Z" fill="${c.color}08"/>`;
    }
  });
  html+=timelineBounds.map(b=>`<rect class="phase-hit" data-phase="${b.id}" x="${b.x}" y="0" width="${Math.max(1,b.end-b.x)}" height="${height}" fill="transparent" tabindex="0" role="button" aria-label="编辑 ${esc(project.nodes.find(n=>n.id===b.id).name)}"><title>${esc(project.nodes.find(n=>n.id===b.id).name)} · 起点 ${formatTime(b.start)} · 终点 ${formatTime(b.finish)}</title></rect><rect class="phase-resizer" data-resize="${b.id}" x="${b.end-4}" y="0" width="8" height="29"><title>拖动调整持续时间</title></rect>`).join('');
  const px=mapTime(progress*currentSchedule.total);
  html+=`<g id="playhead" ${progress===0?'visibility="hidden"':''}><path class="playhead" d="M${px} 29V${height}"/><path d="M${px-4} 25h8l-4 5Z" fill="#d6f2df"/></g>`;
  svg.innerHTML=html;
  $('#total-time').textContent=`T = ${formatTime(currentSchedule.total)}`;
  $('#scale-btn').innerHTML=`${icon('settings')}${realTime?'真实时间':'阶段等宽'}`;
}

const rfTools = {
  list_serial_ports:'列出串口', read_status:'读取状态', set_frequency:'设置频率',
  set_power_level:'设置功率级别', set_power_range:'切换功率档', set_output:'切换 RFout',
  read_input_power:'读取 RFin 功率'
};
const rfBusy = new Set();
const rfResults = new Map();
function rfField(key,label,value,attrs='') {
  return `<label class="field"><span class="field-label">${label}</span><input data-param="${key}" value="${esc(value)}" ${attrs} aria-label="${label}"></label>`;
}
function rfInspector(n) {
  const p=n.params, op=p.rfTool;
  const options=Object.entries(rfTools).map(([key,label])=>`<option value="${key}" ${op===key?'selected':''}>${label}</option>`).join('');
  const toggle=(key,label)=>`<label class="toggle-row"><span>${label}</span><input class="switch" type="checkbox" data-param="${key}" ${p[key]?'checked':''}></label>`;
  const fields={
    set_frequency:()=>rfField('rfMHz','频率 (MHz)',p.rfMHz,'type="number" min="34.4" max="4400" step="any"'),
    set_power_level:()=>rfField('rfLevel','功率级别 (0–63)',p.rfLevel,'type="number" min="0" max="63" step="1"'),
    set_power_range:()=>toggle('rfHigh','高功率档（关闭为低档）'),
    set_output:()=>toggle('rfEnabled','开启 RFout')
  };
  const local = location.origin==='http://127.0.0.1:4173'||location.origin==='http://localhost:4173';
  const controls=local ? `<div class="inspector-actions">${fields[op]?'<button class="btn" data-action="rfPreview">预览指令</button>':''}<button class="btn" data-action="rfExecute">${fields[op]?'写入设备':'执行查询'}</button></div>`
    : '<button class="btn" data-action="rfLocal">在本地服务中调用插件</button>';
  return `<hr class="inspector-divider"><div class="section-caption">${icon('device')}SynthNV 插件</div>
    <label class="field"><span class="field-label">操作</span><select aria-label="插件操作" data-param="rfTool">${options}</select></label>
    ${op==='list_serial_ports'?'':rfField('rfPort','串口',p.rfPort,'maxlength="128" placeholder="选择设备后填写"')}
    ${op==='list_serial_ports'||op==='read_status'?'':rfField('rfSerial','仪器序列号',p.rfSerial,'maxlength="80" placeholder="取自读取状态"')}
    ${fields[op]?.()||''}${controls}<pre style="white-space:pre-wrap;overflow-wrap:anywhere" aria-live="polite">${esc(rfResults.get(n.id)||'')}</pre>`;
}
async function callRf(preview) {
  const n=current();
  if(n?.type!=='synthnv'||rfBusy.has(n.id))return;
  const p=n.params, name=p.rfTool, args={};
  if(name!=='list_serial_ports')args.port=p.rfPort||(preview?'preview':'');
  if(!['list_serial_ports','read_status'].includes(name))args.serial_number=p.rfSerial||(preview?'preview':'');
  if(args.port===''||args.serial_number===''){toast('请填写目标串口和所需的仪器序列号',true);return;}
  if(name.startsWith('set_'))args.preview=preview;
  if(name==='set_frequency')args.frequency_mhz=p.rfMHz;
  if(name==='set_power_level')args.level=p.rfLevel;
  if(name==='set_power_range')args.power_range=p.rfHigh?'high':'low';
  if(name==='set_output')args.enabled=p.rfEnabled;
  rfBusy.add(n.id);rfResults.set(n.id,'正在调用插件…');renderInspector();
  try{
    const res=await fetch('/api/windfreak',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,arguments:args})});
    const reply=await res.json();
    rfResults.set(n.id,rfTools[name]+' · '+(preview?'预览':'执行')+'\n'+reply.result);
  }catch(e){rfResults.set(n.id,'插件连接失败：'+e.message);}
  finally{rfBusy.delete(n.id);if(current()?.id===n.id)renderInspector();}
}


function renderInspector() {
  const n=current(), el=$('#inspector');
  $('.monitor-img').hidden=!n;
  $('.image-monitor .empty-state').hidden=Boolean(n);
  if(!n){el.innerHTML='<div class="empty-state">选择一个实验模块<br>在这里调整参数</div>';return;}
  const t=TYPES[n.type],p=n.params,time=currentSchedule.times.get(n.id);
  el.innerHTML=`<div class="inspector-top"><div class="selected-title" style="--accent:${t.color}"><span class="node-icon">${icon(t.icon)}</span><div><h2>${esc(n.name)}</h2><div class="muted">${t.en} · ${esc(n.id.toUpperCase())}</div></div></div><div class="inspector-tabs"><button data-tab="params" class="${inspectorTab==='params'?'active':''}">参数设置</button><button data-tab="channels" class="${inspectorTab==='channels'?'active':''}">通道映射</button></div></div>
    <div class="inspector-content">${inspectorTab==='channels'?inspectorChannels(n):`
      <div class="section-caption">${icon('clock')}阶段设置</div>
      <label class="field"><span class="field-label">模块名称</span><input data-field="name" value="${esc(n.name)}" maxlength="60" aria-label="模块名称"></label>
      <div class="field-grid"><label class="field"><span class="field-label">持续时间</span><span class="input-unit"><input data-field="duration" type="number" min="0.001" max="1000000" step="0.1" value="${n.duration}" aria-label="持续时间"><span>ms</span></span></label><div class="field"><span class="field-label">开始时间</span><div class="readonly" title="由连线依赖自动计算">${formatTime(time.start)}</div></div></div>
      ${n.type==='synthnv'?rfInspector(n):`<hr class="inspector-divider"><div class="section-caption">${icon('laser')}输出参数</div>
      <label class="field"><span class="param-label"><span>激光失谐 <span class="subtle">/ MHz</span></span><input data-param="detuning" type="number" value="${p.detuning}" min="-200" max="200" step="1" aria-label="激光失谐"></span><input type="range" min="-200" max="200" value="${p.detuning}" data-range="detuning" aria-label="拖动调整激光失谐"><span class="range-limits"><span>−200</span><span>+200</span></span></label>
      <div class="field-grid"><label class="field"><span class="field-label">起始光强</span><span class="input-unit"><input data-param="power" type="number" min="0" max="100" step="1" value="${p.power}" aria-label="起始光强"><span>%</span></span></label><label class="field"><span class="field-label">结束光强</span><span class="input-unit"><input data-param="endPower" type="number" min="0" max="100" step="1" value="${p.endPower}" aria-label="结束光强"><span>%</span></span></label></div>
      <div class="wave-preview" title="线性光强变化"><svg viewBox="0 0 220 32" preserveAspectRatio="none"><path d="M0 28H220M0 14H220" stroke="#28363d" stroke-dasharray="3 5"/><path d="M0 ${28-p.power*.24}L220 ${28-p.endPower*.24}" stroke="${t.color}" stroke-width="1.6" fill="none"/><circle cx="1" cy="${28-p.power*.24}" r="2" fill="${t.color}"/><circle cx="219" cy="${28-p.endPower*.24}" r="2" fill="${t.color}"/></svg></div>
      <label class="field" style="margin-top:16px"><span class="param-label"><span>磁场梯度 <span class="subtle">/ G·cm⁻¹</span></span><input data-param="gradient" type="number" min="0" max="100" step=".1" value="${p.gradient}" aria-label="磁场梯度"></span></label>
      <hr class="inspector-divider"><label class="toggle-row"><span>再泵浦光</span><input class="switch" type="checkbox" data-param="repump" ${p.repump?'checked':''} aria-label="再泵浦光"></label><label class="toggle-row"><span>相机触发</span><input class="switch" type="checkbox" data-param="camera" ${p.camera?'checked':''} aria-label="相机触发"></label>`}
      <div class="inspector-actions"><button class="btn ghost" data-action="duplicate">${icon('copy')}复制模块</button><button class="btn ghost" data-action="delete" aria-label="删除选中模块">${icon('trash')}删除</button></div>`}</div>
    `;
  drawCloud();
}
function inspectorChannels(n) {
  return `<div class="section-caption">${icon('device')}虚拟通道映射</div>${CHANNELS.map(c=>`<div class="toggle-row"><span class="row"><i class="dot" style="color:${c.color}"></i>${c.name}</span><span class="badge mono">${esc(project.mapping[c.id])}</span></div>`).join('')}<p class="small-help" style="margin:18px 0">每个阶段定义五路虚拟输出。通道标识用于前端序列展示与校验，所有状态均在浏览器内模拟。</p><button class="btn" data-action="devices">${icon('settings')}编辑映射</button>`;
}
function drawCloud() {
  const canvas=$('#cloud'); if(!canvas)return;
  const ctx=canvas.getContext('2d'); if(!ctx)return;
  const w=canvas.width,h=canvas.height,img=ctx.createImageData(w,h);
  const tof=project.nodes.filter(n=>n.type==='tof').reduce((sum,n)=>sum+n.duration,0);
  const sx=18+Math.min(100,tof)*1.5, sy=sx*.78;
  const palette=[[9,16,28],[29,33,59],[76,45,79],[137,60,84],[214,111,84],[246,184,111],[255,227,166]];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
    const gx=(x-w*.52)/sx,gy=(y-h*.51)/sy;
    const val=Math.max(0,Math.min(1,Math.exp(-.5*(gx*gx+gy*gy))*.96+((Math.sin(x*12.989+y*78.233)*43758.54)%1)*.022));
    const a=Math.min(5,Math.floor(val*6)),mix=val*6-a,idx=(y*w+x)*4;
    for(let c=0;c<3;c++)img.data[idx+c]=palette[a][c]*(1-mix)+palette[a+1][c]*mix;
    img.data[idx+3]=255;
  }
  ctx.putImageData(img,0,0); ctx.strokeStyle='#a8b9ca38'; ctx.lineWidth=1; ctx.setLineDash([4,6]);ctx.beginPath();ctx.moveTo(w*.52,15);ctx.lineTo(w*.52,h-15);ctx.moveTo(30,h*.51);ctx.lineTo(w-30,h*.51);ctx.stroke();
}

function renderStatus() {
  const issues=conflicts(project),empty=!project.nodes.length;
  $$('[data-debug-link]').forEach(a=>a.href='./debug.html#project='+encodeURIComponent(JSON.stringify(project)));
  $('#project-name').textContent=`${project.species} · ${project.name}`;
  const el=$('#validation-status'); el.classList.toggle('error-text',issues.length>0);el.classList.toggle('state-ok',!issues.length);
  el.innerHTML=issues.length?`${icon('shield')}${issues.length} 处时序冲突`:empty?`${icon('flow')}等待添加模块`:`${icon('shield')}序列校验通过`;
  el.title=issues.join('\n');
  $('#status-count').textContent=`${project.nodes.length} stages / ${CHANNELS.length} channels`;
  $('#status-duration').textContent=formatTime(currentSchedule.total);
  $('[data-action="undo"]').disabled=!history.length;
  $('[data-action="redo"]').disabled=!future.length;
  updateRunControls();
}
function renderAll() { currentSchedule=schedule(project);renderLibrary();renderNodes();renderTimeline();renderInspector();renderStatus(); }
function selectNode(id,open=false) {
  selected=id;$$('.node').forEach(n=>{n.classList.toggle('selected',n.dataset.id===id);n.setAttribute('aria-pressed',String(n.dataset.id===id));});renderConnections();renderMinimap();renderInspector();renderTimeline();
  if(open)sequenceDock.reveal('inspector');
}

function addNode(type,position) {
  if(project.nodes.length>=100){toast('最多支持 100 个模块',true);return;}
  const id='n'+Date.now().toString(36)+Math.floor(Math.random()*1000).toString(36);
  mutate(()=>{
    const anchor=current()||currentSchedule.ordered.at(-1);
    const n=makeNode(type,id,position?.x??(anchor?anchor.x+32:40),position?.y??(anchor?anchor.y+192:70));
    project.nodes.push(n);
    if(anchor){const outgoing=project.edges.filter(e=>e.from===anchor.id);project.edges=project.edges.filter(e=>e.from!==anchor.id);project.edges.push({from:anchor.id,to:id});for(const e of outgoing)project.edges.push({from:id,to:e.to});}
    selected=id;
  },`已添加${TYPES[type].name}`);
  if(!position) {sequenceDock.reveal('flow');fitCanvas();}
}
function applyConnection(from,to) {
  try {const next=connect(project,from,to);mutate(()=>{project=next;},'已建立阶段依赖');}
  catch(e){toast(e.message,true);}connecting=null;renderNodes();
}
function deleteSelected() { if(!selected)return;const name=current()?.name;mutate(()=>{project=removeNode(project,selected);selected=project.nodes[0]?.id;},`已删除${name}，可撤销恢复`); }
function duplicateNode() {
  const n=current();if(!n)return;if(project.nodes.length>=100){toast('最多支持 100 个模块',true);return;}
  const type=n.type,params=clone(n.params),duration=n.duration,name=n.name;
  addNode(type,{x:n.x+32,y:n.y+184}); const copy=current();copy.params=params;copy.duration=duration;copy.name=(name+' 副本').slice(0,60);renderAll();persist();
}
function editField(input) {
  const n=current();if(!n)return;
  const key=input.dataset.field||input.dataset.param,value=input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value):input.value.trim();
  if(input.type==='number'&&(!input.value||!Number.isFinite(value)||value<Number(input.min)||value>Number(input.max))) {toast(`请输入 ${input.min} 到 ${input.max} 之间的数值`,true);renderInspector();return;}
  if(key==='rfLevel'&&!Number.isInteger(value)){toast('功率级别必须是整数',true);renderInspector();return;}
  if(key==='name'&&!value){toast('模块名称不能为空',true);renderInspector();return;}
  if((input.dataset.field?n[key]:n.params[key])===value)return;
  mutate(()=>{if(input.dataset.field)n[key]=value;else n.params[key]=value;});
}

function updateRunControls() {
  $('#run-btn').innerHTML=playing?`${icon('pause')}暂停模拟`:progress>0&&progress<1?`${icon('play')}继续模拟`:`${icon('play')}模拟运行`;
  $('#stop-btn').hidden=!playing&&progress===0;
  $('#run-btn').disabled=!project.nodes.length;
}
function showRunProgress() {
  const time=progress*currentSchedule.total;
  $$('.node').forEach(el=>{const t=currentSchedule.times.get(el.dataset.id);el.classList.toggle('running',playing&&time>=t.start&&time<t.end);});
  const active=currentSchedule.ordered.find(n=>{const t=currentSchedule.times.get(n.id);return time>=t.start&&time<t.end;});
  $('#run-status').innerHTML=progress===1?`${icon('check')}模拟完成`:progress===0?'<i class="dot"></i>就绪':`${playing?'模拟中':'已暂停'} · ${active?esc(active.name):'完成'} <span class="mono">${Math.round(progress*100)}%</span>`;
  renderTimeline();
}
function run() {
  if(playing){playing=false;cancelAnimationFrame(frame);updateRunControls();showRunProgress();return;}
  const issues=conflicts(project);
  if(issues.length){openModal('时序校验未通过',`<p>存在同时占用输出通道的阶段，请调整连线后运行。</p>${issues.map(i=>`<p class="error-text">${esc(i)}</p>`).join('')}`);return;}
  if(!project.nodes.length)return;
  if(progress>=1){progress=0;runTime=0;}
  playing=true;lastFrame=performance.now();updateRunControls();
  toast('开始模拟 · 为便于观察，播放时长固定为 8 秒');
  function tick(now) {
    if(!playing)return;
    runTime+=now-lastFrame;lastFrame=now;progress=Math.min(1,runTime/8000);showRunProgress();
    if(progress===1){playing=false;updateRunControls();showRunProgress();
      publishSequence(sequenceSnapshot(project));
      runLog.unshift({name:project.name,date:new Date().toISOString(),total:currentSchedule.total,count:project.nodes.length});runLog=runLog.slice(0,30);
      try{localStorage.setItem('atom-studio-runs',JSON.stringify(runLog));toast('模拟完成，运行记录已更新');}catch{toast('模拟完成，但运行记录未能保存',true);}
      applyWorkspaceProject();return;
    }
    frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);
}
function stopRun(notify=true) { playing=false;progress=0;runTime=0;cancelAnimationFrame(frame);updateRunControls();showRunProgress();applyWorkspaceProject();if(notify)toast('模拟已停止'); }

function openModal(title,body,footer='') {
  const modal=$('#modal');modal.innerHTML=`<div class="modal-head"><h2>${title}</h2>${ib('close','close-modal','关闭弹窗')}</div><div class="modal-body">${body}</div>${footer?`<div class="modal-foot">${footer}</div>`:''}`;
  if(!modal.open)modal.showModal();
}
function templates() {
  openModal('序列库',`<p>从模板开始搭建。载入后可通过撤销返回当前实验。</p><button class="template" data-template="mot">${icon('atom')}<span>⁸⁷Rb · MOT 装载与冷却<small>装载 → 压缩 → PGC → TOF → 成像 · 5 个阶段</small></span>${icon('chevron','arrow')}</button><button class="template" data-template="pulse">${icon('laser')}<span>脉冲与探测<small>激光脉冲 → 等待 → 成像 · 3 个阶段</small></span>${icon('chevron','arrow')}</button><button class="template" data-template="empty">${icon('plus')}<span>空白实验<small>从零编排你的实验序列</small></span>${icon('chevron','arrow')}</button>`);
}
function loadTemplate(type) {
  mutate(()=>{
    project=demoProject();
    if(type==='empty'){project.name='未命名实验';project.nodes=[];project.edges=[];}
    if(type==='pulse'){project.name='脉冲与探测';project.nodes=[makeNode('pulse','n1',40,100),makeNode('wait','n2',286,100),makeNode('imaging','n3',532,100)];project.edges=[{from:'n1',to:'n2'},{from:'n2',to:'n3'}];}
    selected=project.nodes[0]?.id;
  },'已载入模板');$('#modal').close();fitCanvas();
}
function devices() {
  openModal('虚拟通道映射',`<p>为虚拟实验设置输出通道标识。这些标识只参与前端序列展示与校验，所有状态均在浏览器内模拟。</p>${CHANNELS.map(c=>`<div class="mapping-row"><label for="map-${c.id}"><i class="dot" style="color:${c.color}"></i>${c.name}<span class="subtle">${c.unit}</span></label><input id="map-${c.id}" data-mapping="${c.id}" value="${esc(project.mapping[c.id])}" maxlength="32"></div>`).join('')}<p class="small-help" style="margin-top:20px;margin-bottom:0">同一输出不能复用同一通道标识；导出的 JSON 会保留此配置。</p>`,`<button class="btn ghost" data-action="close-modal">取消</button><button class="btn primary" data-action="save-mapping">保存映射</button>`);
}
function showRuns() {
  openModal('运行记录',`<p>仅记录本浏览器内完成的模拟运行；这些记录不代表真实实验采集。</p>${runLog.length?runLog.map((r,i)=>`<div class="run-item">${icon('check')}<div>${esc(r.name)}<small>${new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'}).format(new Date(r.date))} · ${r.count} 个阶段</small></div><span class="mono">${formatTime(r.total)}</span></div>`).join(''):'<div class="empty-state">还没有运行记录<br>完成一次模拟后，记录会显示在这里。</div>'}`);
}
function help() {
  openModal('搭建你的实验流程',`<p>用阶段模块描述一次实验。连线决定执行依赖，画布位置只影响布局。所有数值均为可编辑示例。</p><div class="help-list"><div><strong>01 · 添加与移动</strong><span>点击或拖入左侧模块。拖动模块自由排布；空白处拖动平移画布。</span></div><div><strong>02 · 连接阶段</strong><span>从右侧输出点拖到输入点，也可依次点击。点击连线可断开。</span></div><div><strong>03 · 调整参数</strong><span>选择模块后编辑右侧参数；时序图会立即更新。拖动阶段末端可调时长。</span></div><div><strong>04 · 保存与验证</strong><span>修改自动保存在本浏览器。导出 JSON 备份，或模拟运行验证流程。</span></div></div><p style="margin-top:20px"><kbd>Ctrl Z</kbd> 撤销 · <kbd>Ctrl Shift Z</kbd> 重做 · <kbd>Delete</kbd> 删除模块 · <kbd>F</kbd> 适应画布 · 方向键移动模块 · <kbd>Esc</kbd> 取消连线</p><p class="small-help">等宽时序便于查看短阶段，真实时间按持续时间比例绘制。光强为线性变化；失谐、梯度和 TTL 在阶段内恒定。成像预览为合成示意，模拟运行不计算原子动力学。</p><p class="small-help" style="margin-bottom:0">通道与时序概念参考 <a href="https://docs.labscriptsuite.org/projects/labscript/en/latest/introduction/" target="_blank" rel="noreferrer">labscript 官方文档</a>。当前版本不生成 labscript 指令。</p>`);
}
function settings() {
  openModal('工作台设置',`<label class="toggle-row"><span>模块拖动对齐网格（8 px）</span><input id="snap-setting" class="switch" type="checkbox" ${snap?'checked':''}></label><p style="margin-top:20px">实验自动保存到当前浏览器。导出文件可在其他浏览器导入；更换设备不会自动同步。</p><button class="btn" data-action="export">${icon('download')}导出当前实验</button>`);
}
function menu() {
  openModal('工作台菜单',`<div class="help-list">${[['chart','debug','连续调试模式'],['laser','pdh','PDH 锁频'],['layers','templates','序列库'],['chart','runs','运行记录'],['device','devices','通道映射'],['settings','settings','工作台设置'],['help','help','使用帮助'],['layers','order','调整执行顺序']].map(([i,a,t])=>`<button class="btn" data-action="${a}">${icon(i)}${t}</button>`).join('')}</div>`);
}
function editProject() {
  openModal('实验设置',`<label class="field"><span class="field-label">实验名称</span><input id="edit-name" value="${esc(project.name)}" maxlength="80"></label><label class="field"><span class="field-label">原子种类</span><input id="edit-species" value="${esc(project.species)}" maxlength="24" list="species-list"><datalist id="species-list"><option value="⁸⁷Rb"><option value="⁸⁵Rb"><option value="¹³³Cs"><option value="¹⁷⁴Yb"><option value="¹⁷¹Yb"><option value="⁸⁸Sr"><option value="⁸⁷Sr"><option value="⁶Li"></datalist></label><p class="small-help">原子种类用于标记实验。更改种类不会自动修改示例参数或生成物理模型。</p>`,`<button class="btn ghost" data-action="close-modal">取消</button><button class="btn primary" data-action="save-project">保存设置</button>`);
}
function showOrder() {
  openModal('执行顺序',`<p>使用上下箭头调整阶段顺序。调整后会将全部模块连接成单一顺序序列。</p>${currentSchedule.ordered.map((n,i)=>`<div class="sequence-row ${n.id===selected?'selected':''}"><span class="mono subtle">${String(i+1).padStart(2,'0')}</span><span>${esc(n.name)}</span><div class="row"><button class="icon-btn" data-move="${n.id}" data-dir="-1" ${i===0?'disabled':''} aria-label="上移 ${esc(n.name)}">${icon('up')}</button><button class="icon-btn" data-move="${n.id}" data-dir="1" ${i===project.nodes.length-1?'disabled':''} aria-label="下移 ${esc(n.name)}">${icon('down')}</button></div></div>`).join('')||'<div class="empty-state">请先添加实验模块</div>'}`);
}
function reorder(id,dir) {
  const order=[...currentSchedule.ordered];const index=order.findIndex(n=>n.id===id),to=index+dir;
  if(to<0||to>=order.length)return;
  [order[index],order[to]]=[order[to],order[index]];
  mutate(()=>{project.edges=order.slice(1).map((n,i)=>({from:order[i].id,to:n.id}));selected=id;});showOrder();
}
function arrange() {
  mutate(()=>{currentSchedule.ordered.forEach((n,i)=>{n.x=40+(i%3)*246;n.y=70+Math.floor(i/3)*212;});},'已整理画布');fitCanvas();
}
function exportProject() {
  const blob=new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=`${project.name.replace(/[<>:"/\\|?*]/g,'_')}.atom.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);toast('实验序列已导出为 JSON');
}

const actions={
 rfPreview:()=>callRf(true), rfExecute:()=>callRf(false),
 rfLocal:()=>window.open('http://127.0.0.1:4173/sequence.html#'+new URLSearchParams({project:JSON.stringify(project)}),'_blank','noopener'),
 debug:()=>$('[data-debug-link]').click(),
 pdh:()=>$('.topnav a[href*="pdh" i]').click(),
 workbench:showFlow,flow:showFlow,timeline:()=>sequenceDock.maximize('timeline'),
 templates,runs:showRuns,devices,help,settings,menu,project:editProject,order:showOrder,arrange,
 undo:()=>undo(),redo:()=>undo(true),export:exportProject,import:()=>$('#import-file').click(),run,stop:()=>stopRun(),
 'zoom-in':()=>changeZoom(.1),'zoom-out':()=>changeZoom(-.1),fit:fitCanvas,
 'time-scale':()=>{realTime=!realTime;renderTimeline();toast(realTime?'已按真实时间比例显示':'已按阶段等宽显示，横轴为非线性时间');},
 inspector:()=>sequenceDock.reveal('inspector'),library:()=>sequenceDock.reveal('library'),
 duplicate:duplicateNode,delete:deleteSelected,'close-modal':()=>$('#modal').close(),
 'save-project':()=>{const name=$('#edit-name').value.trim(),species=$('#edit-species').value.trim();if(!name||!species){toast('请填写实验名称和原子种类',true);return;}mutate(()=>{project.name=name;project.species=species;});$('#modal').close();},
 'save-mapping':()=>{const mapping=Object.fromEntries($$('[data-mapping]').map(i=>[i.dataset.mapping,i.value.trim()]));if(Object.values(mapping).some(v=>!v)||new Set(Object.values(mapping).map(v=>v.toUpperCase())).size!==5){toast('请填写不重复的通道标识',true);return;}mutate(()=>{project.mapping=mapping;},'通道映射已保存');$('#modal').close();}
};
function showFlow() {
  sequenceDock.restore();
  sequenceDock.reveal('flow');
  fitCanvas();
}

document.addEventListener('click',e=>{
  const port=e.target.closest('[data-port]');
  if(port&&e.detail===0){if(port.dataset.port==='out'){connecting=port.dataset.node;renderNodes();toast('已选择输出端口，请选择下一阶段输入端口');}else if(connecting)applyConnection(connecting,port.dataset.node);return;}
  const action=e.target.closest('[data-action]');if(action){actions[action.dataset.action]?.();return;}
  const type=e.target.closest('[data-type]');if(type){addNode(type.dataset.type);return;}
  const filterEl=e.target.closest('[data-filter]');if(filterEl){filter=filterEl.dataset.filter;renderLibrary();return;}
  const tab=e.target.closest('[data-tab]');if(tab){inspectorTab=tab.dataset.tab;renderInspector();return;}
  const template=e.target.closest('[data-template]');if(template){loadTemplate(template.dataset.template);return;}
  const move=e.target.closest('[data-move]');if(move){reorder(move.dataset.move,Number(move.dataset.dir));return;}
  const edit=e.target.closest('[data-node-action]');if(edit){selectNode(edit.dataset.nodeAction,true);return;}
  const phase=e.target.closest('[data-phase]');if(phase){selectNode(phase.dataset.phase,true);return;}
  const edge=e.target.closest('[data-from]');if(edge){mutate(()=>{project.edges=project.edges.filter(x=>!(x.from===edge.dataset.from&&x.to===edge.dataset.to));},'连线已断开；可使用撤销恢复');return;}
});
$('#search').addEventListener('input',e=>{query=e.target.value;renderLibrary();});
document.addEventListener('change',e=>{
  if(e.target.matches('[data-field],[data-param]'))editField(e.target);
  if(e.target.id==='snap-setting')snap=e.target.checked;
});
// Commit typed inspector edits before moving to another mode as well.
document.addEventListener('focusout',e=>{
  if(e.target.isConnected&&e.target.matches('[data-field],[data-param]'))editField(e.target);
});
let rangeBefore=null;
document.addEventListener('input',e=>{
  if(!e.target.dataset.range)return;
  if(!rangeBefore) {rangeBefore=clone(project);stopRun(false);}
  const n=current();if(!n)return;
  n.params[e.target.dataset.range]=Number(e.target.value);
  $(`[data-param="${e.target.dataset.range}"]`).value=e.target.value;
  renderNodes();renderTimeline();
});
document.addEventListener('change',e=>{
  if(e.target.dataset.range&&rangeBefore){history.push(rangeBefore);future=[];rangeBefore=null;renderAll();persist();}
});

document.addEventListener('dragstart',e=>{
  const item=e.target.closest('[data-type]');if(item){e.dataTransfer.setData('application/atom-module',item.dataset.type);e.dataTransfer.effectAllowed='copy';}
});
$('#canvas').addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('application/atom-module')){e.preventDefault();e.dataTransfer.dropEffect='copy';$('#canvas').classList.add('drag-over');}});
$('#canvas').addEventListener('dragleave',e=>{if(!$('#canvas').contains(e.relatedTarget))$('#canvas').classList.remove('drag-over');});
$('#canvas').addEventListener('drop',e=>{
  e.preventDefault();$('#canvas').classList.remove('drag-over');const type=e.dataTransfer.getData('application/atom-module');if(!Object.hasOwn(TYPES,type))return;
  const r=$('#canvas').getBoundingClientRect();addNode(type,{x:Math.max(0,Math.round(((e.clientX-r.left-pan.x)/zoom-102)/8)*8),y:Math.max(0,Math.round(((e.clientY-r.top-pan.y)/zoom-35)/8)*8)});
});

$('#canvas').addEventListener('pointerdown',e=>{
  if(e.button!==0)return;
  const port=e.target.closest('[data-port]');
  if(port) {
    e.preventDefault();e.stopPropagation();
    if(port.dataset.port==='out') {connecting=port.dataset.node;drag={kind:'connection',startX:e.clientX,startY:e.clientY,from:connecting};renderNodes();}
    else if(connecting)applyConnection(connecting,port.dataset.node);
    else toast('先选择上一阶段的输出端口');
    return;
  }
  if(e.target.closest('button,.zoom-control,.minimap,.edge-hit'))return;
  const node=e.target.closest('.node');
  if(node){
    const n=project.nodes.find(n=>n.id===node.dataset.id);selectNode(n.id,false);
    drag={kind:'node',id:n.id,startX:e.clientX,startY:e.clientY,x:n.x,y:n.y,before:clone(project),moved:false};
    $('#canvas').focus({preventScroll:true});
  }else{drag={kind:'pan',startX:e.clientX,startY:e.clientY,x:pan.x,y:pan.y};$('#canvas').classList.add('is-panning');}
});
document.addEventListener('pointermove',e=>{
  if(!drag)return;
  const dx=e.clientX-drag.startX,dy=e.clientY-drag.startY;
  if(drag.kind==='node'){
    if(Math.abs(dx)+Math.abs(dy)<4&&!drag.moved)return;
    if(!drag.moved)stopRun(false);drag.moved=true;
    const n=project.nodes.find(n=>n.id===drag.id),grid=snap?8:1;
    n.x=Math.max(0,Math.min(9500,Math.round((drag.x+dx/zoom)/grid)*grid));n.y=Math.max(0,Math.min(9500,Math.round((drag.y+dy/zoom)/grid)*grid));
    const el=$(`[data-id="${n.id}"]`);el.style.left=`${n.x}px`;el.style.top=`${n.y}px`;el.classList.add('dragging');renderConnections();renderMinimap();
  }else if(drag.kind==='pan'){pan.x=drag.x+dx;pan.y=drag.y+dy;updateTransform();}
  else if(drag.kind==='connection'){
    const n=project.nodes.find(n=>n.id===drag.from),r=$('#canvas').getBoundingClientRect(),x=(e.clientX-r.left-pan.x)/zoom,y=(e.clientY-r.top-pan.y)/zoom;
    renderConnections(`M${n.x+204},${n.y+73} C${n.x+250},${n.y+73} ${x-50},${y} ${x},${y}`);
  }else if(drag.kind==='duration'){
    const n=project.nodes.find(n=>n.id===drag.id);
    n.duration=Math.max(.001,Math.min(1000000,Number((drag.duration+dx*drag.msPerPx).toFixed(3))));
    drag.moved=true;currentSchedule=schedule(project);renderTimeline();renderNodes();renderInspector();renderStatus();
  }
});
document.addEventListener('pointerup',e=>{
  if(!drag)return;
  if(drag.kind==='node'){
    if(drag.moved){history.push(drag.before);future=[];persist();renderNodes();renderStatus();}
    else selectNode(drag.id,window.innerWidth<=1080);
  }else if(drag.kind==='connection'){
    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-port="in"]');
    if(target)applyConnection(drag.from,target.dataset.node);
    else if(Math.abs(e.clientX-drag.startX)+Math.abs(e.clientY-drag.startY)>8){connecting=null;renderNodes();toast('将连线拖到模块左侧的输入端口');}
  }else if(drag.kind==='duration'&&drag.moved){history.push(drag.before);future=[];persist();renderAll();}
  drag=null;$('#canvas').classList.remove('is-panning');
});
document.addEventListener('pointercancel',()=>{if(drag?.before){project=drag.before;renderAll();}drag=null;connecting=null;$('#canvas').classList.remove('is-panning');});
$('#canvas').addEventListener('wheel',e=>{e.preventDefault();changeZoom(e.deltaY>0?-.05:.05);},{passive:false});
$('#timeline-svg').addEventListener('pointerdown',e=>{
  const hit=e.target.closest('[data-resize]');if(!hit||e.button!==0)return;e.preventDefault();
  stopRun(false);const id=hit.dataset.resize,n=project.nodes.find(n=>n.id===id),b=timelineBounds.find(x=>x.id===id);
  drag={kind:'duration',id,startX:e.clientX,startY:e.clientY,duration:n.duration,msPerPx:n.duration/Math.max(10,b.end-b.x),before:clone(project),moved:false};selected=id;
});
document.addEventListener('keydown',e=>{
  const typing=e.target.matches('input,textarea,select,[contenteditable]');
  if(e.key==='Escape'){connecting=null;drag=null;renderNodes();return;}
  if(typing||$('#modal').open)return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey);return;}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();exportProject();return;}
  if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();deleteSelected();}
  if(e.key.toLowerCase()==='f'){e.preventDefault();fitCanvas();}
  if(e.key==='/'){e.preventDefault();sequenceDock.reveal('library');$('#search').focus();}
  if(e.key==='Enter'&&e.target.matches('.node'))selectNode(e.target.dataset.id,true);
  if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-phase]')){e.preventDefault();selectNode(e.target.dataset.phase,true);}
  if(e.key.startsWith('Arrow')&&selected&&(e.target===$('#canvas')||e.target.matches('.node'))){e.preventDefault();const n=current(),step=e.shiftKey?40:8;mutate(()=>{n.x=Math.max(0,n.x+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0));n.y=Math.max(0,n.y+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0));});$('#canvas').focus({preventScroll:true});}
});
$('#import-file').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  try{if(file.size>2_000_000)throw new Error('文件超过 2 MB，请选择实验序列 JSON');const next=validateProject(JSON.parse(await file.text()));mutate(()=>{project=next;selected=project.nodes[0]?.id;},'实验序列已导入');fitCanvas();}
  catch(err){toast(err instanceof SyntaxError?'JSON 语法不正确，原实验已保留':err.message,true);}e.target.value='';
});
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('#modal').close();}});
let resizeFrame;
new ResizeObserver(()=>{
  cancelAnimationFrame(resizeFrame);
  resizeFrame=requestAnimationFrame(()=>{if(!drag)fitCanvas();});
}).observe($('#canvas'));
new ResizeObserver(renderTimeline).observe($('#timeline-chart'));
window.addEventListener('pagehide',()=>{if(saveTimer&&!saveFailed&&!loadError){try{localStorage.setItem(KEY,JSON.stringify(project));}catch{}}});

renderAll();requestAnimationFrame(fitCanvas);if(loadError)toast(loadError,true);

