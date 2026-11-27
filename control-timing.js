import {channels,groups,clamp,stamp,createStageLens,durationLabel,snapTime,rampValue,editNode,rampLaws,sequenceDuration} from './control-model.js';

const svgNS = 'http://www.w3.org/2000/svg';
const cssColor = name => getComputedStyle(document.documentElement).getPropertyValue('--'+name).trim();
const displayTime = time => time.toFixed(3) + ' μs';

function decimalValue(input, {label,min,max,tick}, previous) {
  const text=input.value.trim();
  const value=Number(text);
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text) || !Number.isFinite(value)) {
    throw new Error(label+'须填写十进制数字');
  }
  if (value<min || value>max) throw new Error(label+'须在 '+min+' 到 '+max+' 之间');
  if (tick && value!==previous) {
    const fraction=(text.split('.')[1]??'').replace(/0+$/,'');
    const nanos=Math.round(value*1000);
    if (fraction.length>3 || nanos%Math.round(tick*1000)!==0) {
      throw new Error(label+'须对齐 '+durationLabel(tick,0)+' 时钟步长');
    }
  }
  return value;
}

export function mountTiming({state,changed,status,reduceMotion}) {
  const id = name => document.getElementById(name);
  const view=id('timing-frame'), overlay=id('wave-overlay');
  const timeline=id('timeline'), tracks=id('tracks'), rows=id('rows'), stages=id('stages'), waves=id('waves');
  const handles=id('handles'), tethers=id('tethers'), inspector=id('inspector'), offset=id('offset');
  const original = state.draftWorkingCopy.stages;
  let viewStages=original.map(stage=>({...stage})), zoom=1, lens, labelWidth, drawFrame=0, interaction, hover, selected;
  let nativeScroll=0, scrollBias=0, pointerX, lensWidth, editor;
  const scrollX = () => timeline.scrollLeft+scrollBias;
  const projectX = x => x-timeline.getBoundingClientRect().left-labelWidth+scrollX();
  const rowByChannel=new Map();
  const primaryPalette = {'Yb-171':'#38bdf8','Sr-88':'#63baff','Rb-87':'#d3809d'};
  const channelColor = channel => channel.color==='singlet-blue' ? primaryPalette[state.draftWorkingCopy.species] : cssColor('ch-'+channel.color);
  function updatePalette() {
    for (const [key,row] of rowByChannel) row.parentElement.style.setProperty('--channel-color',channelColor(channels[key]));
  }
  function initRows() {
    const used=new Set(Object.values(state.draftWorkingCopy.nodes).map(node=>node.channelId));
    for (const group of groups) {
      const section=document.createElement('section');
      section.innerHTML='<div class="group"><strong><button aria-expanded="true">'+group.label+'</button><button class="group-more" aria-pressed="false" title="显示组内全部通道">+'+group.channels.filter(channel=>!used.has(channel.id)).length+'</button></strong></div><div class="group-channels"></div>';
      const holder=section.querySelector('.group-channels'), toggle=section.querySelector('button');
      for (const channel of group.channels) {
        const entry=document.createElement('div'); entry.className='track-row';
        entry.dataset.extra=String(!used.has(channel.id));
        entry.hidden=!used.has(channel.id);
        entry.innerHTML='<div class="row" data-channel="'+channel.id+'"><div class="channel-label"><button class="channel-title" aria-expanded="false"><b></b><small class="num-tabular"></small></button><div class="override" role="group" aria-label="通道覆写"><span class="slider"></span></div><i class="beam" aria-label="模拟输出"></i></div></div><div class="channel-detail" inert><div class="detail-inner"><div class="detail-grid"></div></div></div>';
        const row=entry.querySelector('.row'), detail=entry.querySelector('.channel-detail'), title=row.querySelector('.channel-title');
        title.querySelector('b').textContent=channel.name;
        title.querySelector('small').textContent=channel.port+' · '+channel.unit;
        row.querySelector('.override').setAttribute('aria-label',channel.name+' 通道覆写');
        for (const [mode,label] of [['FOLLOW_SEQ','Seq'],['HOLD_ON','ON'],['HOLD_OFF','OFF']]) {
          const button=document.createElement('button');
          button.textContent=label;button.dataset.override=mode;
          button.setAttribute('aria-label',channel.name+' '+label);
          let armTimer;
          button.onclick=()=>{
            if (mode==='HOLD_ON' && button.dataset.armed!=='true') {
              button.dataset.armed='true';button.textContent='Fire';status('再次按压确认模拟强制开启');
              armTimer=setTimeout(()=>{
                button.dataset.armed='false';button.textContent='ON';
              },2000);
              return;
            }
            if (mode==='HOLD_ON') {clearTimeout(armTimer);button.dataset.armed='false';button.textContent='ON';}
            const slider=button.parentElement.querySelector('.slider');
            if (!reduceMotion()) {
              slider.getAnimations().filter(animation=>!(animation instanceof CSSTransition)).forEach(animation=>animation.cancel());
              slider.animate([{scale:'1 1'},{scale:'1.192 1',offset:.35},{scale:'1 1'}],{duration:100,easing:'cubic-bezier(.20,.74,.22,1)'});
            }
            try {state.requestOverride(channel.id,mode);changed('override',channel.id);}
            catch (error) {status(error.message);}
          };
          row.querySelector('.override').append(button);
        }
        for (const [i,value] of [channel.port,channel.unit,'Clock '+durationLabel(channel.tick,0),'Range '+channel.min+'…'+channel.max,channel.kind+' · Virtual','Seq / Hold'].entries()) {
          const span=document.createElement('span');
          span.className='num-tabular';span.style.setProperty('--delay',Math.min(i*18,54)+'ms');
          span.textContent=value;detail.querySelector('.detail-grid').append(span);
        }
        const insert=document.createElement('button');
        insert.textContent='添加脉冲';
        insert.onclick=()=>insertPulse(channel);
        detail.querySelector('.detail-grid').append(insert);
        title.onclick=()=>setDetails(entry,!detail.classList.contains('open'));
        rowByChannel.set(channel.id,row);holder.append(entry);
      }
      toggle.onclick=()=>{holder.hidden=!holder.hidden;toggle.setAttribute('aria-expanded',String(!holder.hidden));render();};
      section.querySelector('.group-more').onclick=event=>{
        const visible=event.currentTarget.getAttribute('aria-pressed')!=='true';
        event.currentTarget.setAttribute('aria-pressed',String(visible));
        if (visible) {holder.hidden=false;toggle.setAttribute('aria-expanded','true');}
        for (const row of holder.querySelectorAll('[data-extra="true"]')) row.hidden=!visible;
        render();
      };
      rows.append(section);
    }
    updatePalette();
  }
  function setDetails(entry,open) {
    const detail=entry.querySelector('.channel-detail');
    const from=detail.getBoundingClientRect().height;
    const to=open?detail.querySelector('.detail-grid').scrollHeight:0;
    detail.getAnimations().forEach(animation=>animation.cancel());
    detail.classList.toggle('open',open);
    detail.inert=!open;
    entry.querySelector('.channel-title').setAttribute('aria-expanded',String(open));
    detail.style.height=to+'px';
    if (!reduceMotion() && Math.abs(to-from)>.5)
      detail.animate([{height:from+'px'},{height:to+'px'}],{duration:240,easing:'cubic-bezier(.20,.74,.22,1)'});
  }
  function rightWidth() {
    labelWidth=parseFloat(getComputedStyle(id('ruler').firstElementChild).width);
    return Math.max(1,timeline.clientWidth-labelWidth);
  }
  function ruler(nowLens) {
    const fragment=document.createDocumentFragment();
    for (const [i,stage] of nowLens.segments.entries()) {
      const button=document.createElement('button');
      button.className='stage'+(stage.collapsed?' collapsed':'');
      button.style.width=stage.width+'px';
      button.style.translate='calc(-1 * var(--scroll-bias, 0px)) 0';
      button.title=stage.label+' · '+durationLabel(stage.durationUs)+' · 双击折叠';
      button.setAttribute('aria-expanded',String(!stage.collapsed));
      button.innerHTML='<b></b><small class="num-tabular"></small>';
      button.firstElementChild.textContent=stage.collapsed?stage.label.split(' ')[0]:stage.label;
      button.lastElementChild.textContent=durationLabel(stage.durationUs,stage.collapsed?0:2);
      const count=Math.floor(stage.width/50);
      if (!stage.collapsed) for (let tick=0;tick<count;tick++) {
        const span=document.createElement('span');
        span.className='tick num-tabular';span.style.left=(100*tick/count)+'%';
        span.textContent=durationLabel(stage.durationUs*tick/count,stage.width>350?2:0);
        button.append(span);
      }
      const next=nowLens.segments[i+1];
      if (hasBreak(stage,next)) button.insertAdjacentHTML('beforeend','<span class="tick-break">//</span>');
      const toggle=()=>{
        viewStages=viewStages.map(item=>item.id===stage.id?{...item,collapsed:!item.collapsed}:item);
        recalc();
        stages.children[i]?.focus({preventScroll:true});
      };
      button.ondblclick=toggle;
      button.onkeydown=event=>{if (event.key==='Enter' || event.key===' ') {event.preventDefault();event.stopPropagation();toggle();}};
      fragment.append(button);
    }
    stages.replaceChildren(fragment);
  }
  function hasBreak(stage,next) {
    return next && !stage.collapsed && !next.collapsed && Math.max(stage.density/next.density,next.density/stage.density)>2;
  }
  function recalc() {
    const width=rightWidth();
    lensWidth=width;
    lens=createStageLens(viewStages,width,zoom);
    tracks.style.setProperty('--time-width',lens.width+'px');
    ruler(lens);
    render();
  }
  function zoomAt(cursor,factor,local) {
    const absolute=cursor+scrollX();
    const stage=lens.atX(absolute);
    if (stage.collapsed) return;
    const anchor=lens.toTime(absolute);
    if (local) {
      const weight=clamp(stage.visualWeight*factor,.14,20);
      if (weight===stage.visualWeight) return;
      viewStages=viewStages.map(item=>item.id===stage.id?{...item,visualWeight:weight}:item);
    } else {
      const next=clamp(zoom*factor,1,32);
      if (next===zoom) return;
      zoom=next;
    }
    recalc();
    const desired=lens.toX(anchor)-cursor;
    timeline.scrollLeft=desired;
    nativeScroll=timeline.scrollLeft;
    scrollBias=desired-nativeScroll;
    tracks.style.setProperty('--scroll-bias',scrollBias+'px');
    id('cursor').textContent='t = '+displayTime(lens.toTime(cursor+timeline.scrollLeft+scrollBias));
    render();
  }
  function rowLayout() {
    const top=tracks.getBoundingClientRect().top;
    const result=new Map();
    for (const [key,row] of rowByChannel) {
      if (row.closest('.group-channels').hidden || row.parentElement.hidden) continue;
      result.set(key,row.getBoundingClientRect().top-top);
    }
    return result;
  }
  function nodeX(node,edge='start') {return lens.toX(node.resolvedStartUs+(edge==='end'?node.durationUs:0));}
  function nodeY(node,value,rowY) {
    const channel=channels[node.channelId];
    return rowY+32-24*clamp((value-channel.min)/(channel.max-channel.min),0,1);
  }
  function clearAndSize(canvas,width,height) {
    const ratio=window.devicePixelRatio||1;
    const w=Math.round(width*ratio),h=Math.round(height*ratio);
    if (canvas.width!==w) canvas.width=w;
    if (canvas.height!==h) canvas.height=h;
    canvas.style.width=width+'px';canvas.style.height=height+'px';
    const ctx=canvas.getContext('2d');
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);
    return ctx;
  }
  function drawNode(ctx,node,y,stroke,ghost,stair) {
    const start=node.resolvedStartUs,end=start+node.durationUs, channel=channels[node.channelId];
    ctx.strokeStyle=stroke;ctx.fillStyle=stroke;
    for (const [i,stage] of lens.segments.entries()) {
      const a=Math.max(stage.tStartUs,start),b=Math.min(stage.tStartUs+stage.durationUs,end);
      if (a>=b || stage.collapsed) continue;
      const x=t=>stage.x+(t-stage.tStartUs)*stage.density;
      const value=t=>nodeY(node,rampValue(node,(t-start)/node.durationUs),y);
      const xa=x(a),xb=x(b),bottom=y+34;
      const sampleCount=Math.min(80,Math.max(2,Math.ceil((xb-xa)/3)));
      ctx.beginPath();ctx.moveTo(xa,bottom);ctx.lineTo(xa,value(a));
      for (let sample=1;sample<=sampleCount;sample++) {const t=a+(b-a)*sample/sampleCount;ctx.lineTo(x(t),value(t));}
      ctx.lineTo(xb,bottom);
      if (!ghost) {ctx.save();ctx.globalAlpha*=.13;ctx.fill();ctx.restore();}
      ctx.stroke();
      if (hasBreak(stage,lens.segments[i+1]) && end>b && channel.kind!=='TTL') {
        ctx.save();ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(xb-9,value(b));ctx.lineTo(xb+9,value(b));ctx.stroke();ctx.restore();
      }
      const interval=node.dacSampleStepUs;
      if (stair && interval && node.law!=='STEP' && (b-a)/interval<=Math.min(700,Math.max(1,xb-xa)*3)) {
        ctx.save();ctx.globalAlpha*=.42;ctx.strokeStyle='#f5f8ff';ctx.setLineDash([]);ctx.beginPath();
        let previous=a;ctx.moveTo(x(a),value(start+Math.floor((a-start)/interval)*interval));
        for (let tick=start+Math.ceil((a-start)/interval)*interval; tick<=b; tick+=interval) {
          ctx.lineTo(x(tick),value(start+Math.floor((previous-start)/interval)*interval));
          ctx.lineTo(x(tick),value(tick));previous=tick;
        }
        ctx.lineTo(x(b),value(previous));ctx.stroke();ctx.restore();
      }
      if (!ghost && xb-xa>61) {
        ctx.font='10px IBM Plex Mono, monospace';ctx.globalAlpha*=.83;
        ctx.fillText(durationLabel(node.durationUs,1),xa+6,bottom-3,xb-xa-10);
        ctx.globalAlpha/=.83;
      }
    }
  }
  function drawLayer(ctx,sequence,layout,style,alpha,detail=false) {
    if (!sequence) return;
    ctx.save();ctx.globalAlpha=alpha;ctx.lineWidth=style==='draft'?1.65:1.5;
    ctx.setLineDash(style==='draft'?[4,3]:style==='history'?[2,3]:[]);
    for (const node of Object.values(sequence.nodes)) {
      const y=layout.get(node.channelId);
      if (y===undefined) continue;
      const ch=channels[node.channelId];
      const stroke=style==='draft'?'#fbbf24':style==='live'?'#10b981':style==='staged'?'#38bdf8':style==='history'?'#a78bfa':channelColor(ch);
      drawNode(ctx,node,y,stroke,alpha<.5,detail && (hover===node.id || selected===node.id));
    }
    ctx.restore();
  }
  function drawHandles(layout,x0,y0,width,height) {
    const nodes=state.draftWorkingCopy.nodes;
    const desired=new Set();
    for (const node of Object.values(nodes)) {
      const y=layout.get(node.channelId);
      if (y===undefined) continue;
      const edges=['start','end'];
      if (node.law==='EXPONENTIAL') edges.push('curve');
      for (const edge of edges) {
        const x=edge==='curve'?lens.toX(node.resolvedStartUs+node.durationUs*.5):nodeX(node,edge);
        const centerY=edge==='curve'?nodeY(node,rampValue(node,.5),y):edge==='end'?nodeY(node,node.vEnd,y):nodeY(node,node.vStart,y);
        if (x<x0-4 || x>x0+width+4 || centerY<y0-12 || centerY>y0+height+12) continue;
        if (lens.atX(edge==='end'?x-.001:x+.001).collapsed) continue;
        const key=node.id+':'+edge;
        desired.add(key);
        let button=handles.querySelector('[data-key="'+key+'"]');
        if (!button) {
          button=document.createElement('button');button.type='button';button.className='handle '+edge;
          button.dataset.key=key;button.dataset.node=node.id;button.dataset.edge=edge;
          button.onpointerdown=event=>grab(event,node.id,edge);
          button.onmouseenter=()=>{hover=node.id;render();};
          button.onmouseleave=()=>{hover=null;render();};
          button.onclick=event=>{if (event.detail===0 && !interaction) select(node.id);};
          button.onkeydown=event=>keyMove(event,node.id,edge);
          handles.append(button);
        }
        const label=chLabel(node)+' '+({start:'起点',end:'终点',curve:'曲率'})[edge];
        button.setAttribute('aria-label',label);button.title=label+' · '+(edge==='curve'?durationLabel(node.tauUs??node.durationUs):displayTime(edge==='end'?node.resolvedStartUs+node.durationUs:node.resolvedStartUs));
        button.style.setProperty('--channel-color',channelColor(channels[node.channelId]));
        button.style.transform='translate3d('+(x-x0-(edge==='curve'?6:4))+'px,'+(centerY-y0-(edge==='curve'?6:12))+'px,0)';
      }
    }
    for (const button of handles.children) button.classList.toggle('active',interaction?.button===button);
    for (const button of [...handles.children]) if (!desired.has(button.dataset.key) && interaction?.button!==button) button.remove();
  }
  function drawTethers(layout,x0,y0,width,height) {
    tethers.setAttribute('width',width);tethers.setAttribute('height',height);
    const nodes=state.draftWorkingCopy.nodes, active=interaction?.id??hover??selected;
    const connected=new Set(active?[active]:[]);
    for (let i=0;i<Object.keys(nodes).length;i++) {
      let extended=false;
      for (const node of Object.values(nodes)) if (node.anchor && connected.has(node.anchor.parentNodeId) && !connected.has(node.id)) {connected.add(node.id);extended=true;}
      if (!extended) break;
    }
    tethers.replaceChildren();
    const draw=(a,b,c,d)=>{
      const bend=.45*Math.abs(c-a), path=document.createElementNS(svgNS,'path');
      path.setAttribute('d','M '+(a-x0)+' '+(b-y0)+' C '+(a+bend-x0)+' '+(b-y0)+' '+(c-bend-x0)+' '+(d-y0)+' '+(c-x0)+' '+(d-y0));
      tethers.append(path);
    };
    for (const node of Object.values(nodes)) {
      if (!node.anchor || !connected.has(node.id)) continue;
      const parent=nodes[node.anchor.parentNodeId], py=layout.get(parent.channelId), cy=layout.get(node.channelId);
      if (py===undefined || cy===undefined) continue;
      draw(nodeX(parent,node.anchor.referenceEdge==='END'?'end':'start'),py+19,nodeX(node),cy+19);
    }
    const bind=interaction?.bind && interaction.position;
    if (bind) {const node=nodes[interaction.id];draw(nodeX(node),layout.get(node.channelId)+19,bind.x,bind.y);}
  }
  function paint() {
    drawFrame=0;
    if (!lens) return;
    const x0=scrollX(), y0=timeline.scrollTop+56, width=lensWidth, height=Math.max(0,timeline.clientHeight-56);
    overlay.style.width=width+'px';overlay.style.height=height+'px';
    if (!height) return;
    const ctx=clearAndSize(waves,width,height), layout=rowLayout();
    ctx.translate(-x0,-y0);
    const rowColors=['#0f141d','#121824'];
    let index=0;
    for (const y of layout.values()) {
      ctx.fillStyle=rowColors[index++%2];ctx.fillRect(x0,y,width,40);ctx.fillStyle='#24303e';ctx.fillRect(x0,y+39,width,1);
    }
    for (const [i,stage] of lens.segments.entries()) {
      if (stage.x+stage.width<x0 || stage.x>x0+width) continue;
      const count=Math.floor(stage.width/50);
      if (stage.collapsed) {ctx.fillStyle='#172033c0';ctx.fillRect(stage.x,y0,stage.width,height);}
      ctx.fillStyle='#46546b';ctx.fillRect(Math.round(stage.x),y0,1,height);
      if (!stage.collapsed) {
        ctx.fillStyle='#8599b31e';
        for (let tick=1;tick<count*4;tick++) ctx.fillRect(Math.round(stage.x+stage.width*tick/(count*4)),y0,1,height);
      }
      if (hasBreak(stage,lens.segments[i+1])) {
        ctx.fillStyle='#ba9b65';ctx.font='11px monospace';ctx.fillText('//',stage.x+stage.width-10,y0+height-3);
      }
    }
    const draft=state.draftWorkingCopy, staged=state.stagedNextEpoch?.sequence;
    if (state.isDirty || staged) {
      drawLayer(ctx,state.activeHardwareEpoch.sequence,layout,'live',.35);
      drawLayer(ctx,staged,layout,'staged',.95);
      if (state.isDirty) drawLayer(ctx,draft,layout,'draft',1,true);
    } else drawLayer(ctx,draft,layout,state.current?'live':'normal',1,true);
    if (interaction && state.isDirty) drawLayer(ctx,interaction.original,layout,'history',.26);
    if (!interaction && state.ghost) drawLayer(ctx,state.ghost,layout,'history',.26);
    if (state.historicalOverlay) drawLayer(ctx,state.historicalOverlay,layout,'history',.95);
    if (state.playTime!==undefined) {
      ctx.fillStyle='#90eedb';ctx.fillRect(Math.round(lens.toX(state.playTime))+.5,y0,1,height);
    }
    drawHandles(layout,x0,y0,width,height);drawTethers(layout,x0,y0,width,height);
  }
  function render() {if (!drawFrame) drawFrame=requestAnimationFrame(paint);}
  function chLabel(node) {return channels[node.channelId].name;}
  function insertPulse(channel) {
    const sequence=state.draftWorkingCopy, occupied=Object.values(sequence.nodes).filter(node=>node.channelId===channel.id);
    const start=snapTime(Math.max(0,...occupied.map(node=>node.resolvedStartUs+node.durationUs)),channel.tick);
    const stage=sequence.stages.find(item=>start>=item.tStartUs && start<item.tStartUs+item.durationUs);
    if (!stage || start+channel.tick>stage.tStartUs+stage.durationUs) {status('该通道末尾没有可用时间');return;}
    const nodeId=channel.id+'-'+crypto.randomUUID(), value=channel.kind==='TTL'?1:stamp((channel.min+channel.max)*.5);
    const node={id:nodeId,channelId:channel.id,stageId:stage.id,offsetUs:stamp(start-stage.tStartUs),anchor:null,
      resolvedStartUs:start,durationUs:snapTime(Math.min(stage.tStartUs+stage.durationUs-start,Math.max(channel.tick,stage.durationUs*.05)),channel.tick),
      law:'STEP',vStart:value,vEnd:value};
    try {
      state.draftWorkingCopy=editNode(sequence,nodeId,node);changed('draft');select(nodeId);
    } catch (error) {status(error.message);}
  }
  const fieldFormat=new Intl.NumberFormat('en-US',{useGrouping:false,maximumSignificantDigits:17});
  const unsavedEditor = () => editor?.fields.some(field=>field.input.value!==field.baseline);
  function closeInspector() {
    inspector.hidden=true;editor=null;selected=null;render();
  }
  function syncEditor() {
    if (!editor || unsavedEditor()) return;
    const node=state.draftWorkingCopy.nodes[editor.nodeId];
    for (const field of editor.fields) {
      const value=node[field.key]??field.defaultValue;
      const formatted=field.key==='law'?value:fieldFormat.format(value);
      if (formatted!==field.baseline) field.input.value=formatted;
      field.baseline=formatted;
    }
  }
  function select(nodeId) {
    if (editor?.nodeId===nodeId) return;
    if (unsavedEditor()) {status('请先更新或关闭当前脉冲参数');return;}
    selected=nodeId;
    const sequence=state.draftWorkingCopy;
    const node=sequence.nodes[nodeId], channel=channels[node.channelId], total=sequenceDuration(sequence);
    const specs=[
      {key:'resolvedStartUs',name:'start',label:'起点',unit:'μs',min:0,max:total-channel.tick,tick:channel.tick},
      {key:'durationUs',name:'duration',label:'持续时间',unit:'μs',min:channel.tick,max:total,tick:channel.tick}
    ];
    if (channel.kind!=='TTL') specs.push(
      {key:'vStart',name:'from',label:'起值',unit:channel.unit,min:channel.min,max:channel.max},
      {key:'vEnd',name:'to',label:'终值',unit:channel.unit,min:channel.min,max:channel.max},
      {key:'law',name:'law',label:'曲线'},
      {key:'dacSampleStepUs',name:'sample',label:'采样间隔',unit:'μs',min:channel.tick,max:total,tick:channel.tick,defaultValue:channel.tick}
    );
    const heading=document.createElement('b');
    heading.textContent=chLabel(node);heading.title=chLabel(node);
    const fields=specs.map(spec=>{
      const label=document.createElement('label');
      const input=document.createElement(spec.key==='law'?'select':'input');
      input.name=spec.name;
      if (input instanceof HTMLSelectElement) {
        for (const law of rampLaws) input.add(new Option(({STEP:'Step',LINEAR:'Linear',EXPONENTIAL:'Exponential',MIN_JERK:'Minimum-Jerk'})[law],law));
      } else {
        input.type='text';input.inputMode='decimal';input.autocomplete='off';input.spellcheck=false;
        input.required=true;input.className='num-tabular';
        input.title=spec.min+' 到 '+spec.max+' '+spec.unit+(spec.tick?'，步长 '+durationLabel(spec.tick,0):'');
        input.setAttribute('aria-describedby','status');
      }
      label.append(spec.label+(spec.unit?' '+spec.unit:''),input);
      input.oninput=()=>{
        if (input.hasAttribute('aria-invalid')) {input.removeAttribute('aria-invalid');status('');}
      };
      return {...spec,labelElement:label,input,baseline:''};
    });
    const submit=document.createElement('button'),close=document.createElement('button');
    submit.type='submit';submit.textContent='更新草稿';
    close.type='button';close.textContent='关闭';close.onclick=closeInspector;
    inspector.replaceChildren(heading,...fields.map(field=>field.labelElement),submit,close);
    editor={nodeId,fields};
    for (const field of fields) field.baseline=field.input.value;
    syncEditor();
    inspector.hidden=false;
    render();
  }
  function commitInspector() {
    if (!unsavedEditor()) return true;
    const {nodeId,fields}=editor, sequence=state.draftWorkingCopy;
    const node=sequence.nodes[nodeId], values={};
    const invalid=(field,message)=>{
      field.input.setAttribute('aria-invalid','true');
      field.input.focus({preventScroll:true});status(message);return false;
    };
    for (const field of fields) {
      const {key,input,baseline}=field;
      const previous=node[key]??field.defaultValue;
      try {
        input.removeAttribute('aria-invalid');
        if (input.value===baseline) values[key]=previous;
        else if (key==='law') {
          if (!rampLaws.includes(input.value)) throw new Error('请选择有效的曲线类型');
          values[key]=input.value;
        } else values[key]=decimalValue(input,field,previous);
      } catch (error) {
        return invalid(field,error.message);
      }
    }
    try {
      const {resolvedStartUs,...updates}=values;
      if (stamp(resolvedStartUs+updates.durationUs)>sequenceDuration(sequence)) {
        return invalid(fields[updates.durationUs!==node.durationUs?1:0],'脉冲终点超出序列范围');
      }
      if (updates.law==='EXPONENTIAL') updates.tauUs=node.tauUs??updates.durationUs/3.2;
      state.draftWorkingCopy=editNode(sequence,nodeId,{...updates,...shiftStart(node,resolvedStartUs-node.resolvedStartUs)});
      for (const field of fields) field.baseline=field.input.value;
      syncEditor();status('草稿已更新');changed('draft');return true;
    } catch (error) {
      status(error.message);return false;
    }
  }
  inspector.onsubmit=event=>{event.preventDefault();commitInspector();};
  const shiftStart=(node,delta)=>node.anchor?{anchor:{...node.anchor,offsetUs:stamp(node.anchor.offsetUs+delta)}}:{offsetUs:stamp(node.offsetUs+delta)};
  function dragField(node,edge,target) {
    if (edge==='start') return shiftStart(node,target-node.resolvedStartUs);
    return {durationUs:stamp(target-node.resolvedStartUs)};
  }
  function keyMove(event,nodeId,edge) {
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    if (unsavedEditor()) {status('请先更新或关闭当前脉冲参数');return;}
    const node=state.draftWorkingCopy.nodes[nodeId], step=channels[node.channelId].tick*(event.shiftKey?100:1), sign=['ArrowRight','ArrowUp'].includes(event.key)?1:-1;
    try {
      const updates=edge==='curve'?{law:'EXPONENTIAL',tauUs:Math.max(step,(node.tauUs??node.durationUs/3.2)*(1+sign*.1))}:dragField(node,edge,stamp(node.resolvedStartUs+(edge==='end'?node.durationUs:0)+step*sign));
      state.draftWorkingCopy=editNode(state.draftWorkingCopy,nodeId,updates);syncEditor();changed('draft');
    } catch (error) {status(error.message);}
  }
  function grab(event,nodeId,edge) {
    if (event.button!==0 || interaction) return;
    const button=event.currentTarget, original=state.draftWorkingCopy, node=original.nodes[nodeId], channel=channels[node.channelId];
    if (unsavedEditor()) {status('请先更新或关闭当前脉冲参数');return;}
    event.preventDefault();
    button.focus({preventScroll:true});
    const bind=event.shiftKey&&edge==='start';
    interaction={id:nodeId,button,original,bind};
    button.setPointerCapture(event.pointerId);
    const startX=event.clientX,startY=event.clientY,startTime=lens.toTime(projectX(startX));
    let moved=false;
    const move=e=>{
      const x=projectX(e.clientX),y=e.clientY-tracks.getBoundingClientRect().top;
      if (!moved && Math.hypot(e.clientX-startX,e.clientY-startY)<1) return;
      moved=true;
      if (bind) {interaction.position={x,y};render();return;}
      const stage=lens.atX(x);
      if (stage.collapsed) return;
      const time=snapTime(node.resolvedStartUs+(edge==='end'?node.durationUs:0)+lens.toTime(x)-startTime,channel.tick);
      try {
        const update=edge==='curve'?{law:'EXPONENTIAL',tauUs:clamp((node.tauUs??node.durationUs/3.2)*Math.exp((startY-e.clientY)/24),channel.tick,node.durationUs*12)}:dragField(node,edge,time);
        if (edge!=='curve' && channel.kind!=='TTL' && Math.abs(startY-e.clientY)>2) {
          const field=edge==='start'?'vStart':'vEnd';
          update[field]=stamp(clamp(node[field]+(startY-e.clientY)*(channel.max-channel.min)/24,channel.min,channel.max));
        }
        state.draftWorkingCopy=editNode(original,nodeId,update);
        const delta=stamp(time-(node.resolvedStartUs+(edge==='end'?node.durationUs:0)));
        offset.textContent=edge==='curve'?'τ '+durationLabel(update.tauUs):((delta>=0?'+':'')+durationLabel(delta,3)+' | t = '+displayTime(time));
        offset.hidden=false;
        const left=clamp(x-scrollX()-36,0,Math.max(0,lensWidth-offset.offsetWidth));
        const top=Math.max(0,y-timeline.scrollTop-56-30);
        offset.style.transform='translate3d('+left+'px,'+top+'px,0)';
        changed('preview');
      } catch (error) {status(error.message);}
    };
    const finish=e=>{
      button.removeEventListener('pointermove',move);
      button.removeEventListener('pointerup',finish);
      button.removeEventListener('pointercancel',finish);
      const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.handle[data-edge]:not(.curve)');
      if (e.type==='pointercancel') state.draftWorkingCopy=original;
      else if (bind && moved && target && target!==button) {
        const parent=original.nodes[target.dataset.node], referenceEdge=target.dataset.edge==='end'?'END':'START';
        const base=parent.resolvedStartUs+(referenceEdge==='END'?parent.durationUs:0);
        try {state.draftWorkingCopy=editNode(original,nodeId,{anchor:{parentNodeId:parent.id,referenceEdge,offsetUs:stamp(node.resolvedStartUs-base)}});}
        catch (error) {
          status(error.message);
          if (!reduceMotion()) target.animate([{translate:'0px'},{translate:'5px'},{translate:'0px'}],240);
        }
      }
      if (moved && !bind && e.type!=='pointercancel' && original!==state.draftWorkingCopy) {
        state.ghost=original;
        clearTimeout(state.ghostTimer);
        state.ghostTimer=setTimeout(()=>{state.ghost=null;render();},reduceMotion()?0:420);
      }
      interaction=null;offset.hidden=true;
      if (e.type!=='pointercancel' && !moved) select(nodeId);
      if (moved) syncEditor();
      if (original!==state.draftWorkingCopy) changed('draft');else render();
    };
    button.addEventListener('pointermove',move);
    button.addEventListener('pointerup',finish);
    button.addEventListener('pointercancel',finish);
    render();
  }
  function outputs(time) {
    const active=state.activeHardwareEpoch.sequence.nodes;
    const enabled=new Set();
    if (state.current) for (const node of Object.values(active)) {
      if (time>=node.resolvedStartUs && time<node.resolvedStartUs+node.durationUs) enabled.add(node.channelId);
    }
    for (const [key,row] of rowByChannel) {
      const override=state.overrides[key];
      const mode=override?.requestedMode??'FOLLOW_SEQ', confirmed=override?.hardwareMode??'FOLLOW_SEQ';
      const group=row.querySelector('.override'), beam=row.querySelector('.beam');
      if (group.dataset.mode!==mode) {
        group.dataset.mode=mode;
        for (const item of group.querySelectorAll('button')) item.setAttribute('aria-pressed',String(item.dataset.override===mode));
      }
      const on=String(confirmed==='HOLD_ON'||(confirmed==='FOLLOW_SEQ'&&enabled.has(key)));
      if (beam.dataset.on!==on) beam.dataset.on=on;
    }
  }
  initRows();
  id('all-details').onclick=event=>{
    const open=event.currentTarget.getAttribute('aria-expanded')!=='true';
    event.currentTarget.setAttribute('aria-expanded',String(open));
    if (open) for (const holder of rows.querySelectorAll('.group-channels')) {
      holder.hidden=false;holder.previousElementSibling.querySelector('button').setAttribute('aria-expanded','true');
      holder.previousElementSibling.querySelector('.group-more').setAttribute('aria-pressed','true');
      for (const row of holder.children) row.hidden=false;
    }
    // Measure the full targets before applying simultaneous row animations.
    for (const row of rowByChannel.values()) setDetails(row.parentElement,open);
    render();
  };
  timeline.addEventListener('scroll',()=>{
    if (nativeScroll!==timeline.scrollLeft) {
      nativeScroll=timeline.scrollLeft;scrollBias=0;tracks.style.setProperty('--scroll-bias','0px');
    }
    render();
  },{passive:true});
  view.addEventListener('wheel',event=>{
    if (event.shiftKey || Math.abs(event.deltaX)>Math.abs(event.deltaY) || event.target.closest('.channel-label,.ruler-label,.group')) {
      if (overlay.contains(event.target)) {event.preventDefault();timeline.scrollLeft+=event.deltaX||event.deltaY;}
      return;
    }
    // Chromium wheel events may round clientX to a CSS pixel while pointer events retain subpixels.
    const clientX=Math.abs(pointerX-event.clientX)<1?pointerX:event.clientX;
    const cursor=clientX-timeline.getBoundingClientRect().left-labelWidth;
    if (cursor<0) return;
    event.preventDefault();
    if (interaction) return;
    zoomAt(cursor,Math.exp(-clamp(event.deltaY,-140,140)*.002),event.altKey);
  },{passive:false});
  view.addEventListener('pointermove',event=>{
    pointerX=event.clientX;
    const x=projectX(pointerX);
    if (x<scrollX() || interaction) return;
    const time=lens.toTime(x), stage=lens.atX(x);
    id('cursor').textContent=stage.collapsed?stage.label+' · 已折叠':'t = '+displayTime(time);
    const node=state.draftWorkingCopy.nodes[hover];
    if (node && node.law!=='STEP') {
      const fraction=clamp((time-node.resolvedStartUs)/node.durationUs,0,1), d=.0001;
      const slope=(rampValue(node,fraction+d)-rampValue(node,fraction-d))/Math.max(d,clamp(fraction+d,0,1)-clamp(fraction-d,0,1))*1000/node.durationUs;
      id('cursor').textContent+=' · '+slope.toFixed(3)+' '+channels[node.channelId].unit+'/ms';
    }
  });
  view.addEventListener('pointerleave',()=>{pointerX=undefined;});
  id('zoom-out').onclick=()=>zoomAt(rightWidth()*.5,1/1.4,false);
  id('zoom-in').onclick=()=>zoomAt(rightWidth()*.5,1.4,false);
  new ResizeObserver(()=>{
    if (rightWidth()!==lensWidth) recalc();
    else render();
  }).observe(timeline);
  new ResizeObserver(render).observe(rows);
  recalc();
  return {render,outputs,updatePalette,closeInspector,commitInspector,hasInteraction:()=>Boolean(interaction),resetDraft:()=>{
    if (interaction) {
      interaction.button.dispatchEvent(new PointerEvent('pointercancel'));
    }
    hover=null;closeInspector();
  }};
}
