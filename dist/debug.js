import {featurePublisher,stillPlot} from './hub-store.js';
import { mountDock } from './dock.js';
import { CHANNELS,TYPES,clone,demoProject,schedule,validateProject,formatTime } from './core.js';
import { ShotRunner,DEBUG_DEFAULTS,SIGNALS,SHOT_LIMIT,FRAME_WIDTH,FRAME_HEIGHT,validateDebugSettings,snapshotKey } from './debug-model.js';

const $=(q,scope=document)=>scope.querySelector(q),$$=(q,scope=document)=>[...scope.querySelectorAll(q)];
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={atom:'<ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-45 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(45 12 12)"/>',play:'<path d="m8 4 12 8-12 8Z"/>',pause:'<path d="M8 5v14M16 5v14" stroke-width="4"/>',single:'<path d="m5 5 10 7-10 7ZM19 5v14"/>',chart:'<path d="M3 3v18h18M5 15l4-6 5 4 6-9"/>',camera:'<rect x="3" y="6" width="18" height="14" rx="2"/><path d="m8 6 2-3h4l2 3"/><circle cx="12" cy="13" r="4"/>',sliders:'<path d="M4 6h16M4 12h16M4 18h16m-9-15v6m6 0v6m-9 0v6"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 10v7m0-11v1"/>',download:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',repeat:'<path d="M3 8h16l-4-4m4 4-4 4M21 16H5l4 4m-4-4 4-4"/>',check:'<path d="m5 12 4 4L19 6"/>',list:'<path d="M8 5h13M8 12h13M8 19h13M3 5h1m-1 7h1m-1 7h1"/>',pulse:'<path d="M2 17h6V7h5v10h9"/>',trash:'<path d="M4 6h16M9 3h6l1 3M6 6l1 15h10l1-15"/>'};
const ico=(n)=>`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[n]||icons.chart}</svg>`;
const btn=(action,icon,label,cls='btn')=>`<button class="${cls}" data-action="${action}">${ico(icon)}${label}</button>`;
const fmt=(n,d=2)=>Number.isFinite(n)?Number(n.toFixed(d)).toLocaleString('en-US',{maximumFractionDigits:d}):'—';
const idText=id=>`#${String(id).padStart(4,'0')}`;
const timeText=iso=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(iso));
const PROJECT_KEY='atom-studio-project-v1',SETTINGS_KEY='atom-studio-debug-settings-v1',SESSION_KEY='atom-studio-debug-session-v1';
let project=demoProject(),settings=clone(DEBUG_DEFAULTS),notice='';
try{const s=localStorage.getItem(PROJECT_KEY);if(s)project=validateProject(JSON.parse(s));}catch{notice='当前实验缓存无法读取，已显示示例；可导入序列 JSON。';}
try{const s=localStorage.getItem(SETTINGS_KEY);if(s)settings=validateDebugSettings(JSON.parse(s));}catch{notice='调试参数缓存无法读取，已使用默认参数。';}
try{const transferred=new URLSearchParams(location.hash.slice(1)).get('project');if(transferred){project=validateProject(JSON.parse(transferred));try{localStorage.setItem(PROJECT_KEY,JSON.stringify(project));}catch{}history.replaceState(null,'',location.pathname+location.search);}}catch{notice='传入的时序无效，已保留原有实验。';}
const runner=new ShotRunner(project,settings);
try{const saved=sessionStorage.getItem(SESSION_KEY);if(saved)runner.restore(JSON.parse(saved));}catch{notice='无法恢复上次调试记录，已新建会话。';}
let signal='sum',windowSize=60,follow=true,selectedId=runner.records.at(-1)?.id??null,tuneId=project.nodes.find(n=>n.type==='pgc')?.id||project.nodes[0]?.id,tuneField='detuning';
let lastTick=performance.now(),toastTimer,drawTimer,trendPoints=[],roiDrag=null,persistWarning=false,images=new Map();

$('#debug-app').innerHTML=`
<header class="topbar"><a class="brand" href="./index.html" title="返回实验总览">${ico('atom')}<span>Atom Studio</span><small>冷原子实验工作台</small></a><nav class="topnav" aria-label="主导航"><a data-sequence-link href="./sequence.html">时序模式</a><a class="active" href="./debug.html" aria-current="page">调试模式</a><a href="./pdh.html">PDH 锁频</a><a href="./mot.html">3D MOT</a></nav><div class="topbar-right"><span class="badge amber"><i class="dot"></i>虚拟实验室</span><button class="icon-btn" data-action="help" aria-label="调试模型说明">${ico('info')}</button><span class="avatar">A</span></div></header>
<section class="debug-header"><div><div class="eyebrow">EXPERIMENT / CONTINUOUS SHOTS</div><div class="debug-title"><h1>连续 Shot 调试</h1><span class="run-badge" id="debug-status" role="status"></span></div><p id="experiment-summary"></p></div><div class="debug-actions"><div id="debug-layout-controls"></div>${btn('settings','sliders','调试参数','btn mobile-debug')}${btn('single','single','单 Shot','btn ghost')}${btn('stop','pause','本 Shot 后停止')}${btn('start','repeat','开始连续','btn primary')}</div></section>
<div class="debug-alert" id="debug-notice" hidden></div>
<main class="debug-dock"><aside class="debug-sidebar" aria-label="调试参数" tabindex="-1">
 <section class="section"><h2><span><span class="section-title">01</span>正在执行的时序</span><a data-sequence-link href="./sequence.html">编辑 ↗</a></h2><div class="debug-stage-list" id="stage-list"></div><div class="sequence-progress"><i id="sequence-progress"></i></div><div class="run-position"><span id="current-shot">等待启动</span><span id="shot-progress">0%</span></div><div class="debug-pending" id="pending-change" hidden></div></section>
 <section class="section"><h2><span><span class="section-title">02</span>运行中调参</span><span class="subtle">下一 Shot</span></h2><label class="field"><span class="field-label">实验阶段</span><select id="tune-stage" aria-label="实验阶段"></select></label><label class="field"><span class="field-label">待调参数</span><select id="tune-field" aria-label="待调参数"><option value="detuning">激光失谐 / MHz</option><option value="duration">阶段时长 / ms</option><option value="power">起始光强 / %</option><option value="endPower">结束光强 / %</option><option value="gradient">磁场梯度 / G/cm</option></select></label><label class="field"><span class="field-label">新参数值</span><input id="tune-value" type="number" step="any" aria-label="新参数值"></label>${btn('apply-tune','check','应用到下一 Shot')}<p class="debug-note">当前 Shot 使用启动时快照。应用后同步到时序模式。</p></section>
 <section class="section"><h2><span><span class="section-title">03</span>虚拟采集</span>${ico('camera')}</h2><div class="debug-field-row"><label class="field"><span class="field-label">曝光 / μs</span><input id="debug-exposure" type="number" min="100" max="10000" step="100" aria-label="虚拟曝光时间"></label><label class="field"><span class="field-label">增益 / dB</span><input id="debug-gain" type="number" min="0" max="18" step="1" aria-label="虚拟增益"></label></div><div class="debug-field-row"><label class="field"><span class="field-label">回放周期 / s</span><input id="debug-period" type="number" min="0.5" max="30" step="0.1" aria-label="每 Shot 回放周期"></label><label class="field"><span class="field-label">像素噪声 / DN</span><input id="debug-noise" type="number" min="0" max="50" step="1" aria-label="像素噪声"></label></div><div class="spread"><span class="field-label">统计 ROI / px</span><span class="subtle">128 × 96</span></div><div class="roi-fields">${['x','y','w','h'].map(k=>`<label>${{x:'X',y:'Y',w:'宽',h:'高'}[k]}<input id="roi-${k}" type="number" step="1" aria-label="ROI ${k}" min="${k==='w'||k==='h'?4:0}"></label>`).join('')}</div>${btn('apply-camera','check','应用采集参数')}<p class="debug-note">回放周期与实际时序时长独立。图像中可拖拽框选下一 Shot 的 ROI。</p>${btn('disturb','pulse','下一 Shot 信号下降','btn ghost')}</section>
 <section class="section"><h2><span><span class="section-title">04</span>实验数据</span></h2>${btn('import','list','导入时序 JSON','btn ghost')}${btn('export-session','download','导出完整会话 JSON','btn ghost')}<p class="debug-note">保留最近 ${SHOT_LIMIT} 个 Shot。刷新可恢复本标签页记录，恢复后等待手动启动。</p></section>
</aside>

 <section class="debug-overview" aria-label="运行概况"><div class="debug-stat"><div class="debug-stat-label">已完成 Shot</div><div class="debug-stat-value" id="completed-count">0</div><div class="debug-stat-note" id="retained-count">本会话 · 保留 0 条</div></div><div class="debug-stat"><div class="debug-stat-label">当前 Shot</div><div class="debug-stat-value" id="overview-shot">—</div><div class="debug-stat-note" id="active-stage">等待启动</div></div><div class="debug-stat"><div class="debug-stat-label">图像有效率</div><div class="debug-stat-value"><span id="valid-rate">—</span><small>%</small></div><div class="debug-stat-note">保留记录 · 无触发 / 饱和除外</div></div><div class="debug-stat"><div class="debug-stat-label">虚拟累计时间</div><div class="debug-stat-value"><span id="session-clock">0.0</span><small>s</small></div><div class="debug-stat-note" id="cadence-note"></div></div></section>
 <section class="debug-panel observation-panel" aria-label="连续信号观测"><div class="observation-heading"><div class="observation-controls"><select id="signal-choice" aria-label="观测信号">${Object.entries(SIGNALS).map(([k,s])=>`<option value="${k}">${s.name}</option>`).join('')}</select><select id="window-choice" aria-label="趋势显示范围"><option value="30">最近 30 Shot</option><option value="60" selected>最近 60 Shot</option><option value="120">最近 120 Shot</option><option value="300">全部保留记录</option></select><button class="live-toggle" id="follow-btn" data-action="follow" aria-pressed="true"><i class="dot"></i>跟随最新</button></div></div>
 <div class="trend-section"><div class="signal-reading"><div><span class="subtle" id="reading-label">等待首个 Shot</span><div class="signal-value"><span id="signal-value">—</span><small id="signal-unit">MDN</small></div></div><div class="trend-statistics"><div><span>窗口均值 </span><strong id="window-mean">—</strong></div><div><span>相对波动 CV </span><strong id="window-cv">—</strong></div></div></div><div class="trend-wrap"><canvas id="shot-trend" role="img" aria-label="逐 Shot 观测信号趋势图，点击数据点查看对应图像"></canvas><div class="trend-tooltip" id="trend-tooltip"></div></div><div class="chart-legend"><span><i></i>每 Shot 一点</span><span><i class="warning"></i>采集异常</span><span><i class="revision"></i>参数变更</span><span>点击回看 · 采集继续</span></div></div>
 <div class="signal-description" id="signal-description"></div></section>
 <section class="image-section" aria-label="Shot 图像"><div class="image-heading"><strong id="image-title">Shot 图像</strong><span id="image-quality" class="shot-quality">等待触发</span></div><div class="image-viewport"><canvas id="shot-image" width="512" height="384" role="img" aria-label="所选 Shot 合成图像及 ROI，拖拽选择下一 Shot 统计区域"></canvas><div class="image-empty" id="image-empty">${ico('camera')}<span>完成一次时序<br>在这里查看对应图像</span></div></div><div class="image-scale"><span>0</span><i></i><span>4095 DN</span></div><div class="image-meta"><span id="image-time">尚无图像</span><div class="image-tools">${btn('snapshot','list','参数','btn ghost')}${btn('export-image','download','PNG','btn ghost')}</div></div><p class="debug-note" id="roi-note">绿框标记该 Shot 的统计 ROI</p></section>
 <section class="debug-panel shot-feed" aria-label="每 Shot 结果"><div class="shot-feed-head"><span class="shot-feed-count">最近结果 <b class="badge" id="feed-count">0</b></span><div class="row">${btn('history','list','全部记录','btn ghost')}${btn('export-csv','download','导出 CSV','btn ghost')}<button class="icon-btn" data-action="clear" title="清空本页调试记录" aria-label="清空调试记录">${ico('trash')}</button></div></div><div class="shot-strip" id="shot-strip"><div class="shot-empty">${ico('repeat')}<div><strong>一次启动，持续观察。</strong>运行后，每个 Shot 的图像和数值会按顺序出现在这里。</div></div></div><div class="debug-feed-footer"><span>结果流显示最近 24 Shot · 全部记录可回看</span><span id="selection-note">趋势图、图像、数值使用同一 Shot</span></div></section>
</main><div class="debug-explanation">${ico('info')}<div>合成图像 → ROI 统计 → Shot 结果。调参、曝光或 ROI 的变化都会保留在各 Shot 的参数快照中。<br>全部信号来自前端示意模型，未换算为原子数、温度或真实光功率。<button data-action="help" style="padding:0;color:var(--mint)">查看模型与记录说明 ↗</button></div></div>
<footer class="debug-footer"><span>Atom Studio · 纯虚拟实验环境</span><span id="session-save">结果仅存于本浏览器标签页</span><a data-sequence-link href="./sequence.html">← 返回时序模式</a></footer>`;

const debugDock=mountDock({
 root:$('.debug-dock'),
 key:'debug',
 resetHost:$('#debug-layout-controls'),
 panels:[
   {id:'settings',title:'调试参数',element:$('.debug-sidebar')},
   {id:'overview',title:'运行概况',element:$('.debug-overview')},
   {id:'trend',title:'连续信号观测',element:$('.observation-panel')},
   {id:'image',title:'Shot 图像',element:$('.image-section')},
   {id:'feed',title:'Shot 结果流',element:$('.shot-feed')}
 ],
 layout:{axis:'row',sizes:[23,77],children:[
   'settings',
   {axis:'column',sizes:[16,53,31],children:[
     'overview',{axis:'row',sizes:[59,41],children:['trend','image']},'feed'
   ]}
 ]}
});

function toast(message,error=false){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').className=`visible${error?' error':''}`;toastTimer=setTimeout(()=>$('#toast').className='',3500);}
function showNotice(message){$('#debug-notice').textContent=message;$('#debug-notice').hidden=!message;}
function persist(){try{sessionStorage.setItem(SESSION_KEY,JSON.stringify(runner.serialize()));$('#session-save').textContent='最近结果已保存在本标签页';}catch{if(!persistWarning)toast('本页存储空间不足，请导出会话保存结果',true);persistWarning=true;$('#session-save').textContent='结果尚未保存 · 请导出会话';}}
function saveDraft(){try{localStorage.setItem(PROJECT_KEY,JSON.stringify(project));localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));}catch{toast('本地保存不可用，请导出会话保存参数',true);}}
function syncLinks(){const href='./sequence.html#project='+encodeURIComponent(JSON.stringify(project));$$('[data-sequence-link]').forEach(a=>a.href=href);}
function renderSettings(){for(const k of ['exposure','gain','period','noise'])$('#debug-'+k).value=settings[k];for(const k of ['x','y','w','h'])$('#roi-'+k).value=settings.roi[k];}
function renderTune(){const el=$('#tune-stage');el.innerHTML=schedule(project).ordered.map(n=>`<option value="${n.id}">${esc(n.name)}</option>`).join('');if(!project.nodes.some(n=>n.id===tuneId))tuneId=project.nodes[0]?.id;el.value=tuneId||'';syncTuneValue();}
function syncTuneValue(){const n=project.nodes.find(n=>n.id===tuneId);$('#tune-value').value=n?(tuneField==='duration'?n.duration:n.params[tuneField]):'';$('[data-action=apply-tune]').disabled=!n;}
const publishDebug=featurePublisher('debug');
function captureDebug(){
  publishDebug({title:project.name,stats:[runner.records.length+' 条 Shot 记录',settings.exposure+' μs',settings.gain+' dB'],rows:[['回放周期',settings.period+' s'],['噪声',settings.noise+' DN'],['ROI',Object.values(settings.roi).join(' / ')],...schedule(project).ordered.map(n=>[n.name,formatTime(n.duration)])],plots:runner.records.length?[{name:'观测趋势',src:stillPlot('#shot-trend')},{name:$('#image-title').textContent,src:stillPlot('#shot-image')}]:[]});
}
function applyDraft(nextProject,nextSettings,message){runner.setDraft(nextProject,nextSettings);project=clone(runner.project);settings=clone(runner.settings);saveDraft();syncLinks();renderSettings();renderTune();renderStages();renderRun();drawImage();captureDebug();toast(message);}
function renderStages(){const source=runner.current?.sequence||project,s=schedule(source);$('#stage-list').innerHTML=s.ordered.map((n,i)=>`<div class="debug-stage" data-stage="${n.id}"><span class="debug-stage-number">${String(i+1).padStart(2,'0')}</span><span class="debug-stage-name">${esc(n.name)}</span><small>${formatTime(n.duration)}</small></div>`).join('')||'<p class="debug-note">时序中还没有实验阶段</p>';$('#experiment-summary').textContent=`${project.species} · ${project.name} · ${project.nodes.length} 阶段 · 时序 ${formatTime(schedule(project).total)}`;}
function renderRun(){
 const c=runner.current,mode=runner.mode,label={idle:'就绪',running:'连续运行',draining:'本 Shot 后停止',paused:'已停止'}[mode];
 const badge=$('#debug-status');badge.dataset.mode=mode;badge.textContent=mode==='running'&&!runner.continuous?'单 Shot 运行':label;
 $('[data-action=start]').disabled=!!c;$('[data-action=single]').disabled=!!c;$('[data-action=stop]').disabled=!c||runner.stopRequested;$('[data-action=clear]').disabled=!!c;
 $('#overview-shot').textContent=c?idText(c.id):'—';$('#current-shot').textContent=c?`${idText(c.id)} · ${runner.continuous?'连续循环':'单次运行'}`:'等待启动';
 const progress=c?c.elapsed/c.settings.period:0;$('#sequence-progress').style.width=`${progress*100}%`;$('#shot-progress').textContent=`${Math.floor(progress*100)}%`;
 const s=c?schedule(c.sequence):null,active=s?.ordered.find(n=>{const t=s.times.get(n.id);return progress*s.total>=t.start&&progress*s.total<t.end;});
 $('#active-stage').textContent=c?(active?.name||'阶段间等待'):(runner.records.length?'结果已保留':'等待启动');$$('[data-stage]').forEach(e=>e.classList.toggle('active',e.dataset.stage===active?.id));
 $('#session-clock').textContent=fmt(runner.clock,1);$('#cadence-note').textContent=`回放 ${(c?.settings||settings).period} s / Shot`;
 const pending=c&&snapshotKey(c.sequence,c.settings)!==snapshotKey(project,settings),note=$('#pending-change');note.hidden=!pending&&runner.nextAttenuation===1;note.textContent=pending?`参数已排队 → ${idText(c.id+1)} 起生效`:`下一 Shot 将注入信号下降`;
}
function selected(){return runner.records.find(s=>s.id===selectedId)||null;}
function valueOf(s){return s?.metrics?.[signal]??null;}
function valueText(s){return fmt(valueOf(s),SIGNALS[signal].digits);}
function quality(s){return !s?'等待触发':s.status==='no-trigger'?'无相机触发':s.status==='saturated'?'ROI 存在饱和':s.attenuation<1?'已注入扰动':'采集完成';}
function selectShot(id){selectedId=id;follow=false;updateSelection();drawTrend();drawImage();}
function updateSelection(){
 const s=selected(),meta=SIGNALS[signal];$('#signal-unit').textContent=meta.unit;$('#signal-value').textContent=valueText(s);$('#reading-label').textContent=s?`${follow?'最新':'回看'} ${idText(s.id)} · ${meta.name}`:'等待首个 Shot';
 $('#signal-description').textContent=meta.description;$('#follow-btn').setAttribute('aria-pressed',String(follow));
 $('#image-title').textContent=s?`${idText(s.id)} · 合成图像`:'Shot 图像';$('#image-quality').textContent=quality(s);$('#image-quality').className=`shot-quality${s&&s.status!=='ok'?' warn':''}`;
 $('#image-time').textContent=s?`${timeText(s.finishedAt)} · 完成时间`:'尚无图像';
 $('#roi-note').textContent=s?`该 Shot ROI：${s.settings.roi.x}, ${s.settings.roi.y} · ${s.settings.roi.w} × ${s.settings.roi.h} px。拖拽可设置下一 Shot。`:'绿框标记该 Shot 的统计 ROI';
 $('#selection-note').textContent=s?`${follow?'跟随最新':'已固定回看'} ${idText(s.id)} · 参数 ${s.revision}`:'趋势图、图像、数值使用同一 Shot';
 $('[data-action=snapshot]').disabled=!s;$('[data-action=export-image]').disabled=!s?.frame;
 $$('.shot-card').forEach(e=>{const active=Number(e.dataset.shot)===selectedId;e.classList.toggle('selected',active);e.setAttribute('aria-pressed',String(active));});
}
function renderResults(){
 if(follow)selectedId=runner.records.at(-1)?.id??null;
 if(selectedId&&!runner.records.some(s=>s.id===selectedId)){selectedId=runner.records[0]?.id??null;toast('所选 Shot 已超出保留窗口，已显示当前最早记录');}
 const records=runner.records;$('#completed-count').textContent=String(runner.completed);$('#retained-count').textContent=`本会话 · 保留 ${records.length} 条`;
 $('#valid-rate').textContent=records.length?fmt(records.filter(s=>s.status==='ok').length/records.length*100,1):'—';$('#feed-count').textContent=String(records.length);
 const strip=$('#shot-strip'),visible=records.slice(-24),ids=new Set(visible.map(s=>s.id));
 if(records.length)$('.shot-empty',strip)?.remove();
 $$('.shot-card',strip).forEach(e=>{if(!ids.has(Number(e.dataset.shot)))e.remove();});
 for(const s of visible){let card=$(`[data-shot="${s.id}"]`,strip);if(!card){card=document.createElement('button');card.className='shot-card';card.dataset.shot=s.id;card.setAttribute('aria-label',`查看 Shot ${s.id}`);card.innerHTML=`<div class="shot-card-head"><span>${idText(s.id)}</span><span class="${s.status==='ok'?'':'warning'}">${s.status==='ok'?'●':'△'}</span></div><canvas width="252" height="189" aria-hidden="true"></canvas><div class="shot-card-value"></div><div class="shot-card-foot">${timeText(s.finishedAt)}</div>`;strip.append(card);drawFrame($('canvas',card),s,true);}
   $('.shot-card-value',card).innerHTML=`${valueText(s)} <small>${SIGNALS[signal].unit}</small>`;card.title=`${idText(s.id)} · ${quality(s)} · 参数 ${s.revision}`;
 }
 if(!records.length&&!$('.shot-empty',strip))strip.innerHTML=`<div class="shot-empty">${ico('repeat')}<div><strong>一次启动，持续观察。</strong>运行后，每个 Shot 的图像和数值会按顺序出现在这里。</div></div>`;
 if(follow)strip.scrollLeft=strip.scrollWidth;
 const retainedIds=new Set(records.map(s=>s.id));for(const key of images.keys())if(!retainedIds.has(key))images.delete(key);
 updateSelection();drawTrend();drawImage();
}
function frameCanvas(s){
 if(images.has(s.id))return images.get(s.id);
 const canvas=document.createElement('canvas');canvas.width=FRAME_WIDTH;canvas.height=FRAME_HEIGHT;const ctx=canvas.getContext('2d'),data=ctx.createImageData(FRAME_WIDTH,FRAME_HEIGHT);
 const stops=[[11,20,36],[40,75,133],[50,162,172],[155,219,154],[242,214,126],[255,240,207]];
 s.frame.pixels.forEach((v,i)=>{const u=v/4095*5,index=Math.min(4,Math.floor(u)),f=u-index;for(let k=0;k<3;k++)data.data[i*4+k]=Math.round(stops[index][k]*(1-f)+stops[index+1][k]*f);data.data[i*4+3]=255;});
 ctx.putImageData(data,0,0);images.set(s.id,canvas);return canvas;
}
function drawFrame(canvas,s,thumbnail=false){
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;ctx.clearRect(0,0,w,h);ctx.fillStyle='#0b1424';ctx.fillRect(0,0,w,h);
 if(!s?.frame){if(s){ctx.fillStyle='#8797a4';ctx.font='20px sans-serif';ctx.textAlign='center';ctx.fillText('无相机触发',w/2,h/2);}return;}
 ctx.imageSmoothingEnabled=true;ctx.drawImage(frameCanvas(s),0,0,w,h);const r=s.settings.roi;ctx.strokeStyle='#a0e7c7';ctx.lineWidth=thumbnail?1.5:2;ctx.strokeRect(r.x/FRAME_WIDTH*w,r.y/FRAME_HEIGHT*h,r.w/FRAME_WIDTH*w,r.h/FRAME_HEIGHT*h);
 if(!thumbnail){ctx.fillStyle='#a0e7c7';ctx.font='14px monospace';ctx.fillText('ROI',r.x/FRAME_WIDTH*w+5,Math.max(15,r.y/FRAME_HEIGHT*h-6));}
}
function drawImage(){const s=selected(),canvas=$('#shot-image');drawFrame(canvas,s);$('#image-empty').hidden=!!s;if(s?.frame&&(roiDrag||JSON.stringify(settings.roi)!==JSON.stringify(s.settings.roi))){const r=roiDrag?.rectangle||settings.roi,ctx=canvas.getContext('2d');ctx.save();ctx.strokeStyle='#e5bd80';ctx.setLineDash([5,5]);ctx.lineWidth=2;ctx.strokeRect(r.x/FRAME_WIDTH*canvas.width,r.y/FRAME_HEIGHT*canvas.height,r.w/FRAME_WIDTH*canvas.width,r.h/FRAME_HEIGHT*canvas.height);ctx.restore();}}
function plotSetup(){const canvas=$('#shot-trend'),r=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2),w=Math.max(120,r.width||canvas.width/dpr),h=r.height||canvas.height/dpr;if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.font='12px Consolas, monospace';return {ctx,w,h};}
function drawTrend(){
 const records=runner.records.slice(-windowSize),values=records.map(valueOf).filter(Number.isFinite),{ctx,w,h}=plotSetup(),m={left:55,right:14,top:18,bottom:34},pw=w-m.left-m.right,ph=h-m.top-m.bottom;
 let lo=values.length?Math.min(...values):0,hi=values.length?Math.max(...values):1;const pad=Math.max((hi-lo)*.2,Math.abs(hi)*.05,.01);lo-=pad;hi+=pad;
 const xmin=records[0]?.id||1,xmax=Math.max(xmin+Math.min(8,windowSize-1),records.at(-1)?.id||windowSize),X=id=>m.left+(id-xmin)/(xmax-xmin)*pw,Y=v=>m.top+(hi-v)/(hi-lo)*ph;
 ctx.lineWidth=1;ctx.textBaseline='middle';
 for(let i=0;i<=4;i++){const y=m.top+ph*i/4;ctx.strokeStyle='#29373c';ctx.beginPath();ctx.moveTo(m.left,y);ctx.lineTo(w-m.right,y);ctx.stroke();ctx.fillStyle='#7f939d';ctx.textAlign='right';ctx.fillText(fmt(hi-(hi-lo)*i/4,SIGNALS[signal].digits),m.left-8,y);const id=Math.round(xmin+(xmax-xmin)*i/4),x=X(id);ctx.textAlign='center';ctx.fillText('#'+id,x,h-16);}
 ctx.fillStyle='#718a7e';ctx.textAlign='left';ctx.fillText(SIGNALS[signal].unit,4,7);trendPoints=[];let previous=null;
 for(let i=0;i<records.length;i++){const s=records[i],value=valueOf(s),x=X(s.id),y=Number.isFinite(value)?Y(value):h-m.bottom-6;
   if(i&&s.revision!==records[i-1].revision){ctx.strokeStyle='#9bafc355';ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(x,m.top);ctx.lineTo(x,h-m.bottom);ctx.stroke();ctx.setLineDash([]);}
   if(Number.isFinite(value)&&previous){ctx.strokeStyle='#8bd4b2';ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(previous.x,previous.y);ctx.lineTo(x,y);ctx.stroke();}
   previous=Number.isFinite(value)?{x,y}:null;trendPoints.push({id:s.id,x,y});ctx.fillStyle=s.status==='ok'?'#a0e7c7':'#e5b97d';ctx.beginPath();ctx.arc(x,y,s.id===selectedId?4.5:2.4,0,Math.PI*2);ctx.fill();
   if(s.id===selectedId){ctx.strokeStyle='#e1f3e8';ctx.lineWidth=1;ctx.beginPath();ctx.arc(x,y,7.5,0,Math.PI*2);ctx.stroke();}
 }
 if(!records.length){ctx.textAlign='center';ctx.fillStyle='#9aaea6';ctx.fillText('启动连续运行，观察每个 Shot 的变化',m.left+pw/2,m.top+ph/2);}
 const mean=values.length?values.reduce((a,b)=>a+b,0)/values.length:NaN,std=values.length?Math.sqrt(values.reduce((a,b)=>a+(b-mean)**2,0)/values.length):NaN;
 $('#window-mean').textContent=fmt(mean,SIGNALS[signal].digits);$('#window-cv').textContent=values.length>1&&Math.abs(mean)>1e-9?fmt(std/Math.abs(mean)*100,2)+'%':'—';
}
function start(continuous){try{runner.begin(continuous);lastTick=performance.now();renderStages();renderRun();toast(continuous?'连续调试已启动，每 Shot 完成后发布一组结果':'开始单 Shot 模拟');}catch(e){toast(e.message,true);}}
function download(content,type,name){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function csvCell(v){return '"'+String(v??'').replaceAll('"','""')+'"';}
function exportCSV(){
 if(!runner.records.length){toast('还没有已完成的 Shot');return;}
 const header=['shot_id','completed_utc','virtual_end_s','sequence_ms','status','revision','roi_sum_MDN','roi_mean_DN','peak_DN','sigma_x_px','center_x_px','saturated_fraction','roi_x','roi_y','roi_w','roi_h','exposure_us','gain_dB','replay_period_s','attenuation','sequence_json'];
 const rows=runner.records.map(s=>[s.id,s.finishedAt,s.relativeEnd,s.sequenceMs,s.status,s.revision,s.metrics?.sum,s.metrics?.mean,s.metrics?.peak,s.metrics?.sigma,s.metrics?.cx,s.metrics?.saturated,...['x','y','w','h'].map(k=>s.settings.roi[k]),s.settings.exposure,s.settings.gain,s.settings.period,s.attenuation,JSON.stringify(s.sequence)].map(csvCell).join(','));
 download('\uFEFF'+[header.join(','),...rows].join('\r\n'),'text/csv;charset=utf-8','Atom-Studio-shots.csv');toast(`已导出 ${rows.length} 个 Shot，包含各自参数快照`);
}
function modal(title,body){const el=$('#debug-modal');el.innerHTML=`<div class="modal-head"><h2>${title}</h2><button class="icon-btn" data-action="close-modal" aria-label="关闭对话框">${ico('close')}</button></div><div class="modal-body">${body}</div>`;if(!el.open)el.showModal();}
function snapshot(){const s=selected();if(!s)return;modal(`${idText(s.id)} · 参数快照`,`<p>图像、数值与下面的参数来自同一 Shot。${esc(quality(s))}。</p><div class="snapshot-grid"><div><span>完成时间 · UTC+08:00</span>${timeText(s.finishedAt)} · ${new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'short'}).format(new Date(s.finishedAt))}</div><div><span>参数版本 / 原子标记</span>${s.revision} / ${esc(s.sequence.species)}</div><div><span>虚拟曝光 / 增益</span>${s.settings.exposure} μs / ${s.settings.gain} dB</div><div><span>统计区域 x, y, w, h</span>${Object.values(s.settings.roi).join(', ')} px</div><div><span>图像背景 / ROI 饱和比例</span>${fmt(s.metrics?.background,1)} DN / ${fmt(s.metrics?.saturated*100,2)}%</div><div><span>回放周期 / 实际序列时长</span>${s.settings.period} s / ${formatTime(s.sequenceMs)}</div></div><div style="overflow:auto"><table class="shot-table"><thead><tr><th>阶段</th><th>时长</th><th>失谐</th><th>光强始 → 末</th><th>相机</th></tr></thead><tbody>${schedule(s.sequence).ordered.map(n=>`<tr><td>${esc(n.name)}</td><td>${formatTime(n.duration)}</td><td>${n.params.detuning} MHz</td><td>${n.params.power} → ${n.params.endPower}%</td><td>${n.params.camera?'触发':'—'}</td></tr>`).join('')}</tbody></table></div>`);}
function showHistory(){modal('本会话 Shot 记录',`<p>保留最近 ${SHOT_LIMIT} 个 Shot；选择记录后固定回看，连续运行会继续。</p><div style="overflow:auto"><table class="shot-table"><thead><tr><th>Shot</th><th>完成时间</th><th>${SIGNALS[signal].name}</th><th>采集状态</th><th>参数版本</th></tr></thead><tbody>${runner.records.slice().reverse().map(s=>`<tr><td><button data-history-shot="${s.id}">${idText(s.id)}</button></td><td>${timeText(s.finishedAt)}</td><td>${valueText(s)} ${SIGNALS[signal].unit}</td><td>${quality(s)}</td><td class="mono">${s.revision}</td></tr>`).join('')||'<tr><td colspan="5">还没有已完成的 Shot</td></tr>'}</tbody></table></div>`);}
function help(){modal('连续调试 · 模型与记录说明',`<p>时序模式负责编辑一次实验；调试模式重复执行同一时序，以 Shot 为单位发布图像、数值和参数快照。</p><div class="help-list"><div><strong>01 · 持续运行</strong><span>「开始连续」循环执行。「本 Shot 后停止」完成当前 Shot 再停止，不生成半次结果。单 Shot 只完成一次。</span></div><div><strong>02 · 下一 Shot 生效</strong><span>调参、曝光与 ROI 在 Shot 开始时冻结。运行中修改会排入下一 Shot；历史数据不会被新参数改写。趋势图竖线标记参数版本变化。</span></div><div><strong>03 · 观测与回看</strong><span>每 Shot 有一个合成图像；时序没有任何相机触发时记录「无相机触发」，不编造零信号。多触发时本原型仅输出一张 Shot 结果示意图。点趋势或结果卡片固定回看，「跟随最新」恢复实时跟随。</span></div><div><strong>04 · 有限保留与导出</strong><span>趋势窗口可选，结果流显示最近 24 Shot，会话保留最近 300 Shot。CSV 保存各点的原始指标、ROI、采集参数和序列快照；JSON 还包括生成图像所需的确定性种子。刷新恢复已完成记录并停止运行，未完成 Shot 不作为结果。</span></div></div><p style="margin-top:18px">图像为 128 × 96、12 bit 灰度的合成高斯云团，四角各 8 × 8 px 的均值作为背景。MOT 装载时长、PGC 失谐、TOF 时长和曝光/增益的响应是用于演示的函数，其余时序参数保留在快照中。ROI 质心与宽度会受裁剪和噪声影响。</p><p>借鉴既有 FLIR ROI 项目的「图像 + ROI 曲线 + 帧参数快照」组织方式。这里不调用相机 SDK，不连接相机。</p><p class="small-help">运行采用浏览器虚拟时钟。页面在后台或设备休眠时，回放可能变慢，不补造错过的 Shot。图像完成时间使用系统时钟，显示时区 UTC+08:00。</p>`);}
function revealDebugSettings(){debugDock.reveal('settings');$('.debug-sidebar').focus();}
const actions={
 start:()=>start(true),single:()=>start(false),stop:()=>{runner.requestStop();renderRun();toast('将完成当前 Shot，再停止循环');},
 settings:revealDebugSettings,follow:()=>{follow=!follow;if(follow)selectedId=runner.records.at(-1)?.id??null;renderResults();},
 'apply-tune':()=>{try{const next=clone(project),n=next.nodes.find(n=>n.id===tuneId),raw=$('#tune-value').value,value=Number(raw);if(!n||raw===''||!Number.isFinite(value))throw new Error('请输入有效参数值');if(tuneField==='duration')n.duration=value;else n.params[tuneField]=value;applyDraft(validateProject(next),settings,'已应用参数，下一 Shot 将使用新设置');}catch(e){toast(e.message,true);}},
 'apply-camera':()=>{try{const values={};for(const k of ['exposure','gain','period','noise']){if($('#debug-'+k).value==='')throw new Error('采集参数不能为空');values[k]=Number($('#debug-'+k).value);}values.roi=Object.fromEntries(['x','y','w','h'].map(k=>{if($('#roi-'+k).value==='')throw new Error('ROI 不能为空');return[k,Number($('#roi-'+k).value)];}));applyDraft(project,validateDebugSettings(values),'采集参数已应用，下一 Shot 生效');}catch(e){toast(e.message,true);}},
 disturb:()=>{runner.nextAttenuation=.45;renderRun();toast('下一 Shot 的合成信号强度将降至 45%，随后恢复');},
 history:showHistory,snapshot,help,'close-modal':()=>$('#debug-modal').close(),'export-csv':exportCSV,
 'export-session':()=>{download(JSON.stringify({...runner.serialize(),draft:{sequence:project,settings},model:'synthetic-gaussian-v1'},null,2),'application/json','Atom-Studio-debug-session.json');toast('会话已导出，包含图像种子和逐 Shot 参数');},
 'export-image':()=>{const s=selected();if(!s?.frame)return;const canvas=document.createElement('canvas');canvas.width=512;canvas.height=384;drawFrame(canvas,s);canvas.toBlob(blob=>{if(blob)download(blob,'image/png',`Atom-Studio-shot-${s.id}.png`);});},
 import:()=>$('#debug-import').click(),
 clear:()=>{try{runner.clear();selectedId=null;follow=true;images.clear();persist();renderRun();renderResults();captureDebug();toast('本页调试记录已清空，实验时序保留');}catch(e){toast(e.message,true);}}
};
document.addEventListener('click',e=>{const action=e.target.closest('[data-action]');if(action){actions[action.dataset.action]?.();return;}const card=e.target.closest('[data-shot]');if(card){selectShot(Number(card.dataset.shot));return;}const historyShot=e.target.closest('[data-history-shot]');if(historyShot){selectShot(Number(historyShot.dataset.historyShot));$('#debug-modal').close();}});
$('#tune-stage').addEventListener('change',e=>{tuneId=e.target.value;syncTuneValue();});$('#tune-field').addEventListener('change',e=>{tuneField=e.target.value;syncTuneValue();});
$('#signal-choice').addEventListener('change',e=>{signal=e.target.value;renderResults();});$('#window-choice').addEventListener('change',e=>{windowSize=Number(e.target.value);drawTrend();});
$('#debug-import').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>2_000_000)throw new Error('时序文件超过 2 MB');const next=validateProject(JSON.parse(await file.text()));applyDraft(next,settings,'已导入实验时序，下一 Shot 起使用');}catch(err){toast(err instanceof SyntaxError?'JSON 格式有误，原时序已保留':err.message,true);}e.target.value='';});
function nearestTrend(e){const rect=$('#shot-trend').getBoundingClientRect(),x=e.clientX-rect.left;return trendPoints.reduce((best,p)=>!best||Math.abs(p.x-x)<Math.abs(best.x-x)?p:best,null);}
$('#shot-trend').addEventListener('click',e=>{const p=nearestTrend(e);if(p)selectShot(p.id);});
$('#shot-trend').addEventListener('pointermove',e=>{const p=nearestTrend(e),tip=$('#trend-tooltip');if(!p)return;const s=runner.records.find(s=>s.id===p.id);tip.textContent=`${idText(p.id)} · ${valueText(s)} ${SIGNALS[signal].unit}`;tip.style.display='block';tip.style.left=`${Math.max(4,Math.min(p.x-70,$('#shot-trend').clientWidth-185))}px`;});
$('#shot-trend').addEventListener('pointerleave',()=>$('#trend-tooltip').style.display='none');
function imagePoint(e){const r=$('#shot-image').getBoundingClientRect();return {x:Math.max(0,Math.min(FRAME_WIDTH,Math.round((e.clientX-r.left)/r.width*FRAME_WIDTH))),y:Math.max(0,Math.min(FRAME_HEIGHT,Math.round((e.clientY-r.top)/r.height*FRAME_HEIGHT)))};}
$('#shot-image').addEventListener('pointerdown',e=>{if(e.button!==0||!selected()?.frame)return;const p=imagePoint(e);roiDrag={start:p,rectangle:{x:p.x,y:p.y,w:0,h:0}};e.target.setPointerCapture(e.pointerId);});
$('#shot-image').addEventListener('pointermove',e=>{if(!roiDrag)return;const p=imagePoint(e),a=roiDrag.start;roiDrag.rectangle={x:Math.min(a.x,p.x),y:Math.min(a.y,p.y),w:Math.abs(p.x-a.x),h:Math.abs(p.y-a.y)};drawImage();});
$('#shot-image').addEventListener('pointerup',()=>{if(!roiDrag)return;const roi=roiDrag.rectangle;roiDrag=null;if(roi.w<4||roi.h<4){drawImage();return;}try{applyDraft(project,{...settings,roi},'新 ROI 已排入下一 Shot，历史数值保持原统计区域');}catch(e){toast(e.message,true);drawImage();}});
$('#shot-image').addEventListener('pointercancel',()=>{roiDrag=null;drawImage();});
window.addEventListener('storage',e=>{if(e.key!==PROJECT_KEY||!e.newValue)return;try{const next=validateProject(JSON.parse(e.newValue));runner.setDraft(next,settings);project=next;renderTune();renderStages();syncLinks();renderRun();toast('时序模式的修改已同步，下一 Shot 生效');}catch{showNotice('另一个标签页的时序无效，当前调试配置已保留。');}});
window.addEventListener('pagehide',()=>persist());
new ResizeObserver(()=>{clearTimeout(drawTimer);drawTimer=setTimeout(drawTrend,50);}).observe($('.trend-section'));
setInterval(()=>{const now=performance.now(),dt=Math.min(.25,Math.max(0,(now-lastTick)/1000));lastTick=now;if(!runner.current)return;const published=runner.advance(dt);if(published.length){renderStages();renderResults();persist();captureDebug();}renderRun();},50);
renderSettings();renderTune();renderStages();syncLinks();renderRun();renderResults();showNotice(notice);

