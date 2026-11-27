import {featurePublisher,hubRead,hubWrite,profileKey} from './hub-store.js';
import {clamp,exampleSequence,epochLabel,shotLabel,InterruptibleHudSpring,VirtualCycle} from './control-model.js';
import {mountTiming} from './control-timing.js';
import {mountDiagnostics} from './control-diagnostics.js';

const el=id=>document.getElementById(id);
const preferences=window.matchMedia('(prefers-reduced-motion: reduce)');
const reduceMotion=()=>preferences.matches;
const storageKey=profileKey()+'instrument.v1';
const publish=featurePublisher('control');
const saved=hubRead(storageKey,{});
const initial={epochId:1,compiledAtMs:Date.now(),sequence:exampleSequence()};
const state=new VirtualCycle(saved.active??initial,saved.nextEpoch??2,saved.counter??0);
const records=(saved.records??[]).flatMap(record=>{
  const sequence=saved.epochs?.[record.epochId];
  return sequence?[{...record,sequence}]:[];
});
const log=saved.log??[];
let referenceId=saved.referenceId??null, historical=null, overlay=false, loss=false, frame=0, lastFooter=0;
const timeOrigin=performance.timeOrigin;
const preview={id:482,epochId:1,sequence:initial.sequence,attenuation:1,rms:1.6,power:.94,finished:Date.now()};
const status=message=>{el('status').textContent=message;};

function persist() {
  const epochs={};
  const compact=records.map(({sequence,...meta})=>{epochs[meta.epochId]=sequence;return meta;});
  hubWrite(storageKey,{active:state.activeHardwareEpoch,nextEpoch:state.nextEpoch,counter:state.counter,records:compact,epochs,referenceId,log});
}
function updateLog() {
  const filter=el('log-search').value.trim().toLowerCase();
  const list=document.createDocumentFragment();
  for (const item of log) {
    if (!(item.text+' '+item.kind).toLowerCase().includes(filter)) continue;
    const li=document.createElement('li');li.dataset.kind=item.kind;
    li.textContent=new Date(item.at).toLocaleTimeString('en-GB')+'  '+item.text;
    list.append(li);
  }
  el('log').replaceChildren(list);el('log-count').textContent=log.length;
}
function eventLog(kind,text,notify=false) {
  log.unshift({kind,text,at:Date.now()});
  if (log.length>200) log.pop();
  updateLog();
  if (!notify) return;
  const toast=document.createElement('div');toast.className='notice';toast.textContent=text;
  el('notices').prepend(toast);
  if (el('notices').children.length>4) el('notices').lastChild.remove();
  const animation={duration:240,easing:'cubic-bezier(.20,.74,.22,1)'};
  if (!reduceMotion()) toast.animate([{translate:'0 -8px',opacity:0},{translate:'0 0',opacity:1}],animation);
  let time=performance.now(),remaining=4000,timer;
  const schedule=()=>{
    time=performance.now();
    timer=setTimeout(()=>{
      if (!toast.isConnected) return;
      if (reduceMotion()) {toast.remove();return;}
      toast.animate([{translate:'0 0',opacity:1},{translate:'0 -8px',opacity:0}],animation).finished.then(()=>toast.remove(),()=>toast.remove());
    },remaining);
  };
  toast.onpointerenter=()=>{clearTimeout(timer);remaining=Math.max(0,remaining-(performance.now()-time));};
  toast.onpointerleave=schedule;
  schedule();
}
function selectShot(record) {
  historical=record;overlay=false;state.historicalOverlay=null;
  el('historical').hidden=!record;
  el('historical-overlay').setAttribute('aria-pressed','false');
  el('historical-label').textContent=record?'Viewing Historical Shot '+shotLabel(record.id)+' (Epoch '+epochLabel(record.epochId)+')':'';
  diagnostics.select(record);timing.render();refreshStream();
}
function refreshStream() {
  const last=records.at(-1);
  const stale=state.current && performance.now()-state.current.end>1500;
  diagnostics.stream(historical?'history':document.hidden?'paused':state.current?(stale?'stale':last?'live':'armed'):last?'paused':'idle');
}
const diagnostics=mountDiagnostics({preview,records,referenceId,reduceMotion,onSelect:selectShot,onReference:record=>{
  referenceId=record?.id??null;persist();
}});
const timing=mountTiming({state,changed:refresh,status,reduceMotion});
function refresh(reason,channelId) {
  const staged=state.stagedNextEpoch;
  const draft=state.draftWorkingCopy;
  el('epoch').textContent=epochLabel(state.activeHardwareEpoch.epochId)+' 执行版本'+(staged?' · '+epochLabel(staged.epochId)+' 已排队':'')+(state.isDirty?' · 草稿':'');
  el('epoch').dataset.active=state.activeHardwareEpoch.epochId;
  el('epoch').dataset.staged=staged?.epochId??'';
  el('queue').disabled=!state.isDirty;
  el('species').value=draft.species;
  if (reason==='species') timing.updatePalette();
  timing.render();
  if (reason!=='preview') timing.outputs(state.playTime??-1);
  if (reason==='override') {
    // A simulated board ACK may be superseded by another request in the same frame.
    queueMicrotask(()=>{
      const mode=state.overrides[channelId]?.hardwareMode;
      const shot=state.current;
      const trigger=state.activeHardwareEpoch.sequence.nodes[channelId];
      if (shot && mode && trigger && (state.playTime??0)<trigger.resolvedStartUs) {
        if (channelId==='probe') shot.probeEnabled=mode!=='HOLD_OFF';
        if (channelId==='camera') shot.cameraEnabled=mode!=='HOLD_OFF';
      }
      timing.outputs(state.playTime??-1);
    });
  }
}
function queue() {
  if (timing.hasInteraction()) {status('请先结束脉冲拖拽');return;}
  if (!timing.commitInspector()) return;
  if (!state.isDirty) return;
  try {
    const staged=state.queue(Date.now());
    const label=epochLabel(staged.epochId);
    eventLog('compile',label+' 模拟 FPGA 校验通过 · 下一发切入',true);
    status(label+' 已排队');
    refresh('queue');persist();
  } catch (error) {
    const message='编译校验失败 · '+error.message;
    eventLog('fault',message,true);status(message);persist();
  }
}
const interlockLabels={CLOSED_OK:'闭合正常',UNACK_OPEN_FAULT:'断开 · 未确认',ACK_OPEN_FAULT:'断开 · 已知悉'};
function renderInterlocks() {
  for (const [key,value] of Object.entries(state.interlocks)) {
    const circuit=el(key+'-circuit');
    const prior=circuit.dataset.state;
    circuit.dataset.state=value;circuit.querySelector('.circuit-status').textContent=interlockLabels[value];
    circuit.querySelector('.ack').hidden=value!=='UNACK_OPEN_FAULT';
    if (value==='UNACK_OPEN_FAULT' && prior!==value && !reduceMotion()) {
      circuit.animate([{translate:'0'},{translate:'5px'},{translate:'0'}],{duration:240,easing:'cubic-bezier(.20,.74,.22,1)'});
    }
  }
  const locked=state.interlocks.pdh==='CLOSED_OK';
  const safe=state.interlocks.coil==='CLOSED_OK';
  el('simulate-pdh').textContent=locked?'主激光失锁':'主激光重锁';
  el('simulate-coil').textContent=safe?'联锁断开':'联锁恢复';
  el('single').disabled=!safe||Boolean(state.current);
  el('run').disabled=!safe||state.mode==='single'||state.mode==='draining';
}
function start(continuous) {
  const previous=state.current;
  state.start(performance.now(),continuous);
  if (previous===state.current) return;
  if (historical) selectShot(null);
  startOfShot();
  persist();refresh();renderInterlocks();refreshStream();
}
function startOfShot() {
  const current=state.current;
  if (!current) return;
  const {id,epochId,changed}=current;
  const probe=state.overrides.probe?.hardwareMode,camera=state.overrides.camera?.hardwareMode;
  current.probeEnabled=probe!=='HOLD_OFF';current.cameraEnabled=camera!=='HOLD_OFF';
  current.pdhFault=state.interlocks.pdh!=='CLOSED_OK';
  if (changed) eventLog('epoch',shotLabel(id)+' 切入 '+epochLabel(epochId),true);
}
function abort(reason) {
  state.abort();
  status(reason);
  eventLog('fault',reason,true);
  renderInterlocks();refresh();refreshStream();updateCycle(performance.now());
  persist();
}
function finishShot(shot) {
  const degraded=shot.pdhFault||loss;
  loss=false;el('simulate-loss').removeAttribute('aria-pressed');
  const completed={id:shot.id,epochId:shot.epochId,sequence:shot.sequence,finished:Math.round(timeOrigin+shot.end),
    attenuation:degraded?.32:1,rms:shot.pdhFault?18+(shot.id%7)*.3:1.45+(shot.id%11)*.061,
    power:degraded?.33:.87+(shot.id%13)*.006,probeEnabled:shot.probeEnabled,cameraEnabled:shot.cameraEnabled};
  const previous=records.at(-1);
  records.push(completed);
  if (records.length>120) {
    const removed=records.shift();
    if (removed.id===referenceId) diagnostics.clearReference();
    if (removed.id===historical?.id) selectShot(null);
  }
  const fit=diagnostics.accept(completed,previous);
  if (degraded || !fit.converged) eventLog('fault',shotLabel(completed.id)+' · '+epochLabel(completed.epochId)+' · '+(!fit.converged?'未找到有效原子云':'原子数与功率下降'),true);
  const snap=diagnostics.snapshot();
  if (snap) publish({
    title:'Shot '+shotLabel(completed.id)+' · '+epochLabel(completed.epochId),
    stats:['原子数 '+fit.N.toLocaleString(),'峰值 OD '+fit.peak.toFixed(3),'PDH RMS '+completed.rms.toFixed(2)+' mV'],
    plots:[{name:'吸收成像 · OD',src:snap.image}],
    rows:[['TOF 温度',fit.converged?fit.temperature.map(n=>n.toFixed(2)).join(' / ')+' μK':'—'],
      ['拟合优度 R²',fit.r2.toFixed(3)],['原子种类',completed.sequence.species],
      ['执行版本',epochLabel(completed.epochId)],['完成时间',new Date(completed.finished).toLocaleString('zh-CN')]]
  });
  startOfShot();
  persist();refresh();renderInterlocks();refreshStream();
}
function updateCycle(now) {
  const current=state.current;
  const remaining=current?clamp(current.end-now,0,current.durationMs):0;
  const ring=el('cycle-ring');
  ring.style.strokeDasharray='100';
  ring.style.strokeDashoffset=current?String(100*remaining/current.durationMs):'100';
  el('cycle-time').textContent=current?(remaining/1000).toFixed(3)+' s':'—.—— s';
  el('cycle-state').textContent=current?shotLabel(current.id)+' · '+({continuous:'连续',single:'单发',draining:'结束本发'})[state.mode]:state.mode==='aborted'?'已停机':'就绪';
  el('run').textContent=state.mode==='continuous'?'结束本发':'连续采集';
  state.playTime=current?(current.durationMs-remaining)*1000:undefined;
}
function tick(now) {
  frame=requestAnimationFrame(tick);
  const shot=state.advance(now);
  if (shot) {
    if (!reduceMotion()) el('cycle-ring').animate([{filter:'drop-shadow(0 0 0px #31e2bc)'},{filter:'drop-shadow(0 0 7px #31e2bc)',offset:.35},{filter:'drop-shadow(0 0 0px #31e2bc)'}],240);
    finishShot(shot);
  }
  if (state.current || shot) {
    updateCycle(now);
    timing.outputs(state.playTime??-1);
    timing.render();
  }
  if (now-lastFooter>250) {
    lastFooter=now;
    el('clock').textContent=new Date().toLocaleTimeString('en-GB');
    refreshStream();
  }
}
function toggleFault(key) {
  const next=state.interlocks[key]==='CLOSED_OK';
  state.setInterlock(key,next);
  if (next && key==='pdh' && state.current) state.current.pdhFault=true;
  const name=key==='coil'?'线圈联锁':'主激光 PDH';
  const description=next?(key==='coil'?'断开 · 已停机':'失锁'):'已恢复';
  eventLog(next?'fault':'recovery',name+' · '+description,true);
  renderInterlocks();updateCycle(performance.now());refresh();refreshStream();persist();
}
el('simulate-pdh').onclick=()=>toggleFault('pdh');
el('simulate-coil').onclick=()=>toggleFault('coil');
el('simulate-loss').onclick=event=>{
  loss=!loss;event.currentTarget.setAttribute('aria-pressed',String(loss));status(loss?'下一完成发次将模拟掉原子':'取消掉原子注入');
};
for (const ack of document.querySelectorAll('.ack')) ack.onclick=()=>{
  state.acknowledge(ack.dataset.ack);
  eventLog('fault',(ack.dataset.ack==='pdh'?'主激光 PDH':'线圈联锁')+' · 确认知悉，回路仍断开');
  renderInterlocks();persist();
};
el('queue').onclick=queue;
el('species').onchange=event=>{
  state.draftWorkingCopy={...state.draftWorkingCopy,species:event.target.value};refresh('species');
};
el('single').onclick=()=>start(false);
el('run').onclick=()=>{
  if (state.mode==='continuous') {state.stop();updateCycle(performance.now());renderInterlocks();}
  else start(true);
};
el('abort').onclick=()=>abort('模拟 ABORT · 立即停机');
el('historical-overlay').onclick=event=>{
  overlay=!overlay;
  state.historicalOverlay=overlay?historical?.sequence:null;
  event.currentTarget.setAttribute('aria-pressed',String(overlay));timing.render();
};
el('go-live').onclick=()=>selectShot(null);
el('log-search').oninput=updateLog;
el('film-toggle').onclick=event=>{
  const folded=event.currentTarget.getAttribute('aria-expanded')==='true';
  event.currentTarget.setAttribute('aria-expanded',String(!folded));
  el('app').style.setProperty('--filmstrip-h',folded?'32px':'116px');
  el('shots').hidden=folded;
};
document.addEventListener('visibilitychange',()=>{diagnostics.visibility();refreshStream();});
preferences.addEventListener('change',()=>{
  if (reduceMotion()) {
    document.getAnimations().forEach(animation=>animation.cancel());
    cancelAnimationFrame(resizeRAF);
  }
  timing.render();diagnostics.visibility();
});
document.addEventListener('keydown',event=>{
  if (event.key==='Escape') {
    event.preventDefault();
    if (state.current) abort('模拟 ABORT · 立即停机');
    else if (state.isDirty || !el('inspector').hidden) {
      timing.resetDraft();state.draftWorkingCopy=state.stagedNextEpoch?.sequence??state.activeHardwareEpoch.sequence;refresh('species');
      status('已退出草稿预览');
    } else if (historical) selectShot(null);
    return;
  }
  if (event.key==='Enter' && (event.ctrlKey||event.metaKey)) {event.preventDefault();queue();return;}
  if (event.target.closest('input,select,textarea,button,[contenteditable]')) return;
  if (event.code==='Space') {event.preventDefault();start(false);}
  if (event.key==='[' || event.key===']') {event.preventDefault();diagnostics.seek(event.key==='['?-1:1);}
});

const gutter=el('gutter'), workspace=document.querySelector('.docq-main-workspace');
let resizeSpring, resizeRAF=0;
function isStacked(){return matchMedia('(max-width:965px)').matches;}
function split(position) {
  const stacked=isStacked(), size=(stacked?workspace.clientHeight:workspace.clientWidth)-6;
  const value=clamp(position,stacked?80:540,Math.max(stacked?80:540,size-(stacked?80:420)));
  const ratio=value/Math.max(1,size);
  workspace.style.setProperty(stacked?'--top-pane-fr':'--left-pane-fr',ratio*100+'fr');
  workspace.style.setProperty(stacked?'--bottom-pane-fr':'--right-pane-fr',(1-ratio)*100+'fr');
  gutter.setAttribute('aria-orientation',stacked?'horizontal':'vertical');
  gutter.setAttribute('aria-valuenow',String(Math.round(ratio*100)));
}
function positionOfGutter() {
  const rect=gutter.getBoundingClientRect(), parent=workspace.getBoundingClientRect();
  return isStacked()?rect.top-parent.top:rect.left-parent.left;
}
gutter.onpointerdown=event=>{
  if (event.button!==0) return;
  gutter.setPointerCapture(event.pointerId);cancelAnimationFrame(resizeRAF);
  const stacked=isStacked(),coordinate=e=>stacked?e.clientY:e.clientX;
  const start=coordinate(event),base=positionOfGutter();
  let position=base,velocity=0,time=performance.now();
  const move=e=>{
    const now=performance.now(),next=base+coordinate(e)-start;
    split(next);
    const drawn=positionOfGutter();
    velocity=clamp((drawn-position)*1000/Math.max(1,now-time),-1100,1100);position=drawn;time=now;
  };
  const finish=()=>{
    gutter.removeEventListener('pointermove',move);gutter.removeEventListener('pointerup',finish);gutter.removeEventListener('pointercancel',finish);
    if (reduceMotion()) return;
    resizeSpring=new InterruptibleHudSpring(position);
    resizeSpring.velocity=velocity*Math.exp(-(performance.now()-time)/70);
    resizeSpring.setTarget(position+resizeSpring.velocity*.045);
    time=performance.now();
    const follow=now=>{
      const result=resizeSpring.step((now-time)/1000);time=now;
      split(result.value);
      if (!result.settled && !reduceMotion()) resizeRAF=requestAnimationFrame(follow);
    };
    resizeRAF=requestAnimationFrame(follow);
  };
  gutter.addEventListener('pointermove',move);gutter.addEventListener('pointerup',finish);gutter.addEventListener('pointercancel',finish);
};
gutter.onkeydown=event=>{
  if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
  event.preventDefault();split(positionOfGutter()+(['ArrowLeft','ArrowUp'].includes(event.key)?-16:16));
};
updateLog();renderInterlocks();refresh();refreshStream();updateCycle(performance.now());
status('Space 单发 · Ctrl/⌘ + Enter 编译入列 · Esc 停机');
frame=requestAnimationFrame(tick);
window.addEventListener('pagehide',()=>{persist();cancelAnimationFrame(frame);});
window.addEventListener('pageshow',event=>{if (event.persisted) frame=requestAnimationFrame(tick);});
