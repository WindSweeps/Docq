import {clamp,shotLabel,epochLabel,InterruptibleHudSpring} from './control-model.js';
import {createAbsorption,fitAbsorption,paintAbsorption,imagingWidth,imagingHeight,umPerPixel} from './control-imaging.js';

const motionEase='cubic-bezier(.20,.74,.22,1)';
const shortTime = timestamp => new Date(timestamp).toLocaleTimeString('en-GB',{hour12:false});
export function mountDiagnostics({preview,records,referenceId,reduceMotion,onSelect,onReference,onStream}) {
  const el=id=>document.getElementById(id);
  const image=el('image'), viewport=el('image-viewport'), roiLayer=el('roi-layer'), shots=el('shots'), ref=el('reference');
  const source=document.createElement('canvas');source.width=imagingWidth;source.height=imagingHeight;
  const imageModes=el('image-modes');
  const rawCanvas=document.createElement('canvas');rawCanvas.width=imagingWidth;rawCanvas.height=imagingHeight;
  const cache=new WeakMap();
  let latest=records.at(-1)??null, history=null, frame, fit, mode='od', law='gaussian', roam={s:1,x:0,y:0};
  let reference=records.find(shot=>shot.id===referenceId), filmDrag, returnFlight;
  let roi=null, lock='CAPTURING', selecting=false, gesture, pins=[], pi=0, activePing=null;
  let centerX,centerY,roiRAF=0,previousTime=0,lastFit=null,dockMode='idle',lastRender=-Infinity,lockedAt=-Infinity;
  let pendingTelemetry,windowTimer=0;
  const reduced = () => reduceMotion();
  const fitByRecord = record => {
    if (!cache.has(record)) {
      const absorption=createAbsorption(record);
      cache.set(record,{absorption,fit:fitAbsorption(absorption,'gaussian',null)});
    }
    return cache.get(record);
  };
  function animate(element,frames,options) {
    if (reduced()) return null;
    return element.animate(frames,typeof options==='number'?{duration:options,easing:motionEase}:options);
  }
  const metricCards=[
    ['原子总数 N','×10³',value=>(value/1000).toFixed(2)],
    ['峰值 OD','a.u.',value=>value.toFixed(3)],
    ['TOF 温度 Tₓ / Tᵧ','μK',value=>value.map(n=>n.toFixed(2)).join(' / ')],
    ['锁频误差 RMS','mV',value=>value.toFixed(2)]
  ].map(([name,unit,format])=>{
    const article=document.createElement('div');
    article.className='metric';
    article.innerHTML='<small></small><strong class="num-tabular"><span class="value">—</span><span class="trend"></span></strong><span class="unit num-tabular"></span>';
    article.querySelector('small').textContent=name;
    article.querySelector('.unit').textContent=unit;
    article.dataset.metric=name;
    el('metrics').append(article);
    return {article,format,previous:null};
  });
  function updateMeter(id,value,instant) {
    const main=el(id), ghost=main.previousElementSibling;
    const finalized=clamp(value,0,1);
    const meterWidth=Math.max(1,main.parentElement.getBoundingClientRect().width);
    const previous=ghost.getAnimations().length ? ghost.getBoundingClientRect().width/meterWidth : Number(main.dataset.value??finalized);
    ghost.getAnimations().forEach(animation=>animation.cancel());
    const target='scaleX('+finalized+')';
    main.style.transform=target;main.dataset.value=finalized;ghost.style.transform=target;
    if (!instant && Math.abs(finalized-previous)>.001) {
      const from='scaleX('+previous+')';
      animate(ghost,[{transform:from,offset:0},{transform:from,offset:.24,easing:motionEase},{transform:target,offset:1}],420);
    }
  }
  function updateTelemetry(record,instant=false) {
    if (!record) return;
    const data=fitByRecord(record).fit;
    const values=[data.N,data.peak,data.converged?data.temperature:null,record.rms];
    for (const [i,{article,format,previous}] of metricCards.entries()) {
      const value=values[i], trend=article.querySelector('.trend');
      article.querySelector('.value').textContent=value===null?'—':format(value);
      article.title=shotLabel(record.id)+' · '+shortTime(record.finished);
      article.dataset.shot=record.id;
      const change=(Array.isArray(value)?value[0]:value)-(Array.isArray(previous)?previous[0]:previous);
      trend.textContent=previous!==null && value!==null && change!==0?(change>0?'▴':'▾'):'';
      trend.getAnimations().forEach(animation=>animation.cancel());
      if (!instant && trend.textContent) animate(trend,[{translate:'0 '+(change>0?-3:3)+'px'},{translate:'0 0'}],100);
      metricCards[i].previous=value;
    }
    updateMeter('atom-bar',data.N/300000,instant);
    updateMeter('power-bar',record.power,instant);
    lastRender=performance.now();
  }
  function flushTelemetry() {
    windowTimer=0;
    if (document.hidden) return;
    if (pendingTelemetry) updateTelemetry(pendingTelemetry);
    pendingTelemetry=null;
  }
  const shown = () => history??latest??preview;
  const transform = () => {
    const width=viewport.clientWidth,height=viewport.clientHeight;
    const s=Math.min(width/imagingWidth,height/imagingHeight)*roam.s;
    return {s,x:(width-imagingWidth*s)*.5+roam.x,y:(height-imagingHeight*s)*.5+roam.y,width,height};
  };
  function svgPath(svg,d,cls) {
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('d',d);if (cls) path.setAttribute('class',cls);svg.append(path);
    return path;
  }
  function drawAxis(svg,axis,horizontal,t) {
    const width=svg.clientWidth,height=svg.clientHeight;
    if (!width || !height) return;
    svg.setAttribute('viewBox','0 0 '+width+' '+height);
    svg.replaceChildren();
    const {raw,fit:curve}=axis,max=Math.max(1,...raw,...curve);
    const baseline=horizontal?height-10:7, baseScale=(horizontal?height-20:width-16)/max;
    const point=(i,value)=>horizontal ? [t.x+(i+.5)*t.s,baseline-value*baseScale] : [baseline+value*baseScale,t.y+(i+.5)*t.s];
    const line=Array.from(curve,(n,i)=>point(i,n).join(' ')).join(' L ');
    let steps=point(-.5,0).join(' ');
    for (const [i,value] of raw.entries()) steps+=' L '+point(i-.5,value).join(' ')+' L '+point(i+.5,value).join(' ');
    steps+=' L '+point(raw.length-.5,0).join(' ');
    svgPath(svg,'M '+steps+' Z','raw');svgPath(svg,'M '+line,'fit');
  }
  function renderRoi() {
    const t=transform();
    roiLayer.setAttribute('viewBox','0 0 '+t.width+' '+t.height);
    // Keep a ping node alive while updating the static diagnostics overlay.
    roiLayer.querySelectorAll(':scope > :not(.ping)').forEach(node=>node.remove());
    const selectedBox=gesture?.box??roi;
    let box=selectedBox;
    if (lock!=='MANUAL_PREVIEW' && fit) {
      const isLocked=lock==='LOCKED';
      const closure=isLocked?(reduced()?1:clamp((performance.now()-lockedAt)/240,0,1)):0;
      const factor=4-1.12*(1-(1-closure)**3);
      const w=fit.x.width*factor,h=fit.y.width*factor;
      box={x:(centerX?.position??fit.x.mu)-w/2,y:(centerY?.position??fit.y.mu)-h/2,w,h};
      if (lock==='LOST_TARGET'&&!fit.converged) box={x:40,y:27,w:40,h:28};
    }
    if (box) {
      const a=t.x+box.x*t.s,b=t.y+box.y*t.s,w=box.w*t.s,h=box.h*t.s;
      const corners=lock==='CAPTURING'||lock==='LOCKED';
      const d=corners ? ['M',a,b+8,'v -8 h 8 M',a+w-8,b,'h 8 v 8 M',a+w,b+h-8,'v 8 h -8 M',a+8,b+h,'h -8 v -8'].join(' ') :
        'M '+a+' '+b+' h '+w+' v '+h+' h '+(-w)+' Z';
      const shape=svgPath(roiLayer,d,'reticle');shape.dataset.lock=lock;
      if (lock==='LOCKED') {
        const x=a+w/2,y=b+h/2;
        svgPath(roiLayer,'M '+(x-5)+' '+y+' h 10 M '+x+' '+(y-5)+' v 10','reticle').dataset.lock=lock;
      }
    }
    for (const pin of pins) {
      const x=t.x+pin.x*t.s,y=t.y+pin.y*t.s;
      svgPath(roiLayer,'M '+(x-5)+' '+y+' h 10 M '+x+' '+(y-5)+' v 10','pin');
      const label=document.createElementNS('http://www.w3.org/2000/svg','text');
      label.setAttribute('class','pin-label');label.setAttribute('x',x+7);label.setAttribute('y',y-6);label.textContent='#P'+pin.id;
      roiLayer.append(label);
    }
    const names={MANUAL_PREVIEW:'手动 ROI',CAPTURING:'拟合捕获',LOCKED:'质心锁定',LOST_TARGET:'NO CLOUD'};
    el('image-label').textContent=(latest||history?'':'示例帧 · ')+names[lock];
    roiLayer.dataset.lock=lock;
    const pin=pins.at(-1);
    const position=(x,y)=>'('+Math.round(x*umPerPixel)+', '+Math.round(y*umPerPixel)+') μm';
    const center=lock==='LOCKED'?'质心 '+position(fit.x.mu,fit.y.mu)+' · σ '+position(fit.x.width,fit.y.width):'';
    el('pin-coordinates').textContent=pin?'#P'+pin.id+' '+position(pin.x,pin.y)+(lock==='LOCKED'?' · Δ '+position(pin.x-fit.x.mu,pin.y-fit.y.mu):''):center;
  }
  function followCentroid(time) {
    roiRAF=0;
    if (reduced()) {
      centerX=new InterruptibleHudSpring(fit.x.mu);centerY=new InterruptibleHudSpring(fit.y.mu);
      renderRoi();return;
    }
    const dt=(time-previousTime)/1000;previousTime=time;
    const x=centerX.step(dt),y=centerY.step(dt);
    renderRoi();
    if (!x.settled || !y.settled || time-lockedAt<240) roiRAF=requestAnimationFrame(followCentroid);
  }
  function drawImage() {
    if (!frame || !fit) return;
    const t=transform(),ratio=window.devicePixelRatio||1;
    if (!t.width || !t.height) return;
    const w=Math.round(t.width*ratio),h=Math.round(t.height*ratio);
    if (image.width!==w) image.width=w;
    if (image.height!==h) image.height=h;
    const ctx=image.getContext('2d');
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.fillStyle='#0B0E14';ctx.fillRect(0,0,t.width,t.height);
    ctx.imageSmoothingEnabled=roam.s<2.5;
    ctx.drawImage(source,t.x,t.y,imagingWidth*t.s,imagingHeight*t.s);
    drawAxis(el('x-profile'),fit.x,true,t);drawAxis(el('y-profile'),fit.y,false,t);
    el('scale').textContent=Math.round(36/t.s*umPerPixel)+' μm';
    renderRoi();
  }
  function renderFrame() {
    const record=mode==='residual'?(latest??preview):shown();
    const data=fitByRecord(record);
    frame=data.absorption;
    fit=law==='gaussian' && !roi ? data.fit : fitAbsorption(frame,law,roi);
    if (!selecting) {
      const old=lock;
      lock=fit.converged?'LOCKED':'LOST_TARGET';
      if (lock==='LOCKED' && lastFit && Math.hypot(fit.x.mu-lastFit.x.mu,fit.y.mu-lastFit.y.mu)>15 && old==='LOCKED')
        lock='CAPTURING';
      if (reduced() || old!=='LOCKED' || lock!=='LOCKED' || !centerX) {
        cancelAnimationFrame(roiRAF);roiRAF=0;
        centerX=new InterruptibleHudSpring(fit.x.mu);centerY=new InterruptibleHudSpring(fit.y.mu);
        if (lock==='LOCKED' && !reduced()) {
          previousTime=performance.now();lockedAt=previousTime;roiRAF=requestAnimationFrame(followCentroid);
        }
      } else {
        centerX.setTarget(fit.x.mu);centerY.setTarget(fit.y.mu);
        if (!roiRAF) {previousTime=performance.now();roiRAF=requestAnimationFrame(followCentroid);}
      }
      lastFit=fit.converged?fit:null;
    }
    el('fit-stat').replaceChildren();
    for (const text of ['R² '+fit.r2.toFixed(3),'RMS '+fit.rms.toFixed(3),umPerPixel.toFixed(2)+' μm/px']) {
      const row=document.createElement('div');row.textContent=text;el('fit-stat').append(row);
    }
    paintAbsorption(source,frame,mode,reference?fitByRecord(reference).absorption:null);
    for (const button of imageModes.querySelectorAll('button')) button.setAttribute('aria-pressed',String(button.dataset.image===mode));
    drawImage();
  }
  function thumbnail(record,canvas) {
    const data=fitByRecord(record);
    paintAbsorption(rawCanvas,data.absorption,'od');
    canvas.getContext('2d').drawImage(rawCanvas,0,0,canvas.width,canvas.height);
    return data.fit;
  }
  function addShot(record,previous) {
    shots.querySelector('.empty-film')?.remove();
    if (record.epochId!==previous?.epochId) {
      const milestone=document.createElement('span');
      milestone.className='epoch-marker';milestone.dataset.epoch=record.epochId;
      milestone.textContent='◆ '+epochLabel(record.epochId);shots.append(milestone);
    }
    const btn=document.createElement('button');btn.className='shot';btn.dataset.id=record.id;btn.dataset.epoch=record.epochId;
    btn.setAttribute('aria-pressed','false');
    btn.innerHTML='<canvas width="94" height="84"></canvas><span><strong class="num-tabular"></strong><small class="num-tabular"></small><svg viewBox="0 0 56 16" aria-hidden="true"></svg></span>';
    const diagnostic=thumbnail(record,btn.querySelector('canvas'));
    btn.querySelector('strong').textContent=shotLabel(record.id);
    btn.querySelector('small').textContent=epochLabel(record.epochId)+' · '+shortTime(record.finished);
    btn.title=shotLabel(record.id)+' · N '+diagnostic.N.toLocaleString()+' · 右键设为黄金基准';
    const axis=Array.from(diagnostic.x.raw).filter((_,i)=>i%4===0), max=Math.max(1,...axis);
    const spark=svgPath(btn.querySelector('svg'),'M '+axis.map((n,i)=>(56*i/(axis.length-1))+' '+(15-13*n/max)).join(' L '));
    spark.setAttribute('stroke','#55c7b5');spark.setAttribute('fill','none');
    btn.onclick=()=>onSelect(record);
    btn.oncontextmenu=event=>{event.preventDefault();setReference(record,btn);};
    btn.onpointerdown=event=>startFilmDrag(event,record,btn);
    shots.append(btn);
  }
  function flight(node,from,to,remove=true) {
    if (reduced()) {if (remove) node.remove();return;}
    const distance=Math.hypot(to.left-from.left,to.top-from.top),height=Math.min(44,distance*.22);
    const frames=Array.from({length:13},(_,i)=>{
      const t=i/12;
      return {translate:(to.left-from.left)*t+'px '+((to.top-from.top)*t-4*height*t*(1-t))+'px',opacity:1-t*.67};
    });
    const animation=animate(node,frames,420);
    if (remove) animation.finished.then(()=>node.remove(),()=>node.remove());
  }
  function springReturn(node,from,to,velocity) {
    if (reduced()) {node.remove();return;}
    const sx=new InterruptibleHudSpring(from.left),sy=new InterruptibleHudSpring(from.top);
    sx.velocity=velocity.x;sy.velocity=velocity.y;sx.setTarget(to.left);sy.setTarget(to.top);
    let time=performance.now();
    const animateFrame=now=>{
      const dt=(now-time)/1000;time=now;
      const x=sx.step(dt),y=sy.step(dt);
      node.style.translate=(x.value-from.left)+'px '+(y.value-from.top)+'px';
      if (x.settled&&y.settled || reduced()) {node.remove();returnFlight=null;}
      else returnFlight=requestAnimationFrame(animateFrame);
    };
    returnFlight=requestAnimationFrame(animateFrame);
  }
  function cloneShot(btn,where) {
    const pickup=btn.cloneNode(true);pickup.classList.add('pickup');pickup.tabIndex=-1;pickup.setAttribute('aria-hidden','true');
    pickup.querySelector('canvas').getContext('2d').drawImage(btn.querySelector('canvas'),0,0);
    pickup.style.left=where.left+'px';pickup.style.top=where.top+'px';pickup.style.width=where.width+'px';pickup.style.height=where.height+'px';
    el('portal').append(pickup);
    return pickup;
  }
  function startFilmDrag(event,record,btn) {
    if (event.button!==0) return;
    const from=btn.getBoundingClientRect(), sx=event.clientX,sy=event.clientY;
    btn.setPointerCapture(event.pointerId);
    let x=0,y=0,time=performance.now(),velocity={x:0,y:0};
    const move=e=>{
      const nx=e.clientX-sx,ny=e.clientY-sy,now=performance.now(),dt=Math.max(1,now-time)/1000;
      if (!filmDrag && Math.hypot(nx,ny)<5) return;
      if (!filmDrag) {
        if (returnFlight) {cancelAnimationFrame(returnFlight);el('portal').querySelectorAll('.pickup').forEach(node=>node.remove());returnFlight=null;}
        filmDrag=cloneShot(btn,from);ref.dataset.drag='true';
      }
      velocity={x:clamp((nx-x)/dt,-1500,1500),y:clamp((ny-y)/dt,-1500,1500)};
      x=nx;y=ny;time=now;filmDrag.style.translate=x+'px '+y+'px';
    };
    const finish=e=>{
      btn.removeEventListener('pointermove',move);btn.removeEventListener('pointerup',finish);btn.removeEventListener('pointercancel',finish);
      if (!filmDrag) return;
      delete ref.dataset.drag;
      const target=ref.getBoundingClientRect(),pickup=filmDrag;filmDrag=null;
      const current=pickup.getBoundingClientRect();
      pickup.style.left=current.left+'px';pickup.style.top=current.top+'px';pickup.style.translate='';
      if (e.type!=='pointercancel') btn.addEventListener('click',click=>click.stopImmediatePropagation(),{once:true,capture:true});
      if (e.type!=='pointercancel' && e.clientX>=target.left && e.clientX<=target.right && e.clientY>=target.top && e.clientY<=target.bottom) {
        setReference(record);flight(pickup,current,target);
      } else springReturn(pickup,current,from,velocity);
    };
    btn.addEventListener('pointermove',move);btn.addEventListener('pointerup',finish);btn.addEventListener('pointercancel',finish);
  }
  function setReference(record,btn) {
    reference=record;
    ref.textContent=record?'◆ 黄金基准 '+shotLabel(record.id):'◇ 黄金基准';
    const compare=imageModes.querySelector('[data-image="residual"]');
    compare.disabled=!record;
    mode=record?'residual':'od';
    onReference(record);
    renderFrame();
    if (btn && !reduced()) {
      const from=btn.getBoundingClientRect();
      flight(cloneShot(btn,from),from,ref.getBoundingClientRect());
    }
  }
  function select(record) {
    history=record;
    if (record && mode==='residual') mode='od';
    for (const btn of shots.querySelectorAll('.shot')) btn.setAttribute('aria-pressed',String(Number(btn.dataset.id)===record?.id));
    const btn=record && shots.querySelector('.shot[data-id="'+record.id+'"]');
    if (btn) {
      const bounds=shots.getBoundingClientRect(), card=btn.getBoundingClientRect();
      if (card.left<bounds.left) shots.scrollLeft+=card.left-bounds.left;
      else if (card.right>bounds.right) shots.scrollLeft+=card.right-bounds.right;
    }
    const view=shown();
    el('shot-id').textContent=(history?'回放 ':'SHOT ')+(view===preview?'#----':shotLabel(view.id))+(view===preview?'':' · '+shortTime(view.finished));
    updateTelemetry(view===preview?null:view,true);renderFrame();
  }
  function accept(record,previous) {
    latest=record; addShot(record,previous);
    const buttons=shots.querySelectorAll('.shot');
    if (buttons.length>120) {
      const oldest=buttons[0], marker=oldest.previousElementSibling;
      if (marker?.classList.contains('epoch-marker') && buttons[1].dataset.epoch!==oldest.dataset.epoch) marker.remove();
      oldest.remove();
    }
    if (!history) {
      if (!document.hidden) {
        el('shot-id').textContent='SHOT '+shotLabel(record.id)+' · '+shortTime(record.finished);
        renderFrame();
        shots.scrollLeft=shots.scrollWidth;
      }
      pendingTelemetry=record;
      const delay=250-(performance.now()-lastRender);
      if (delay<=0) {
        clearTimeout(windowTimer);
        flushTelemetry();
      } else if (!windowTimer) windowTimer=setTimeout(flushTelemetry,delay);
    }
    el('film-count').textContent=records.length+' 发';
    return fitByRecord(record).fit;
  }
  function stream(state) {
    if (state===dockMode) return;
    dockMode=state;
    el('stream').textContent=({live:'LIVE',armed:'采集曝光等待',paused:'PAUSED',stale:'STALE',idle:'就绪',history:'历史回放'})[state];
    el('stream').dataset.state=state;
    onStream?.(state);
  }
  const toPixel=(clientX,clientY)=>{
    const t=transform(),rect=viewport.getBoundingClientRect();
    return {x:(clientX-rect.left-t.x)/t.s,y:(clientY-rect.top-t.y)/t.s};
  };
  image.oncontextmenu=e=>e.preventDefault();
  image.addEventListener('wheel',e=>{
    e.preventDefault();
    const r=viewport.getBoundingClientRect(), before=toPixel(e.clientX,e.clientY);
    const s=clamp(roam.s*Math.exp(-e.deltaY*.002),1,12);
    roam.s=s;
    const after=transform();
    roam.x+=e.clientX-r.left-after.x-before.x*after.s;
    roam.y+=e.clientY-r.top-after.y-before.y*after.s;
    if (s===1) roam={s:1,x:0,y:0};
    drawImage();
  },{passive:false});
  image.onpointerdown=e=>{
    if (![0,2].includes(e.button)) return;
    gesture={button:e.button,x:e.clientX,y:e.clientY,origX:roam.x,origY:roam.y,pixel:toPixel(e.clientX,e.clientY)};
    image.setPointerCapture(e.pointerId);
  };
  image.onpointermove=e=>{
    if (!gesture) return;
    if (gesture.button===2) {
      roam.x=gesture.origX+e.clientX-gesture.x;roam.y=gesture.origY+e.clientY-gesture.y;drawImage();
    } else if (selecting) {
      const a=gesture.pixel,b=toPixel(e.clientX,e.clientY);
      gesture.box={x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(b.x-a.x),h:Math.abs(b.y-a.y)};
      renderRoi();
    }
  };
  image.onpointercancel=()=>{gesture=null;renderRoi();};
  image.onpointerup=e=>{
    if (!gesture) return;
    const capture=gesture;gesture=null;
    if (capture.button!==0) return;
    if (selecting) {
      if (capture.box?.w>=3 && capture.box.h>=3) {
        const box=capture.box,x=clamp(box.x,0,imagingWidth-1),y=clamp(box.y,0,imagingHeight-1);
        roi={x,y,w:clamp(box.x+box.w-x,1,imagingWidth-x),h:clamp(box.y+box.h-y,1,imagingHeight-y)};
        renderFrame();
      }
      return;
    }
    const pixel=toPixel(e.clientX,e.clientY);
    if (pixel.x<0||pixel.x>=imagingWidth||pixel.y<0||pixel.y>=imagingHeight) return;
    pins.push({...pixel,id:++pi});renderRoi();
    if (!reduced()) {
      activePing?.remove();
      const t=transform(), circle=document.createElementNS('http://www.w3.org/2000/svg','circle');
      circle.setAttribute('class','pin ping');circle.setAttribute('r','6');
      circle.setAttribute('cx',t.x+pixel.x*t.s);circle.setAttribute('cy',t.y+pixel.y*t.s);
      circle.style.transformOrigin='center';circle.style.transformBox='fill-box';
      roiLayer.append(circle);activePing=circle;
      animate(circle,[{scale:'.5',opacity:1},{scale:'3',opacity:0}],420).finished.then(()=>circle.remove(),()=>circle.remove());
    }
  };
  el('roi-mode').onclick=()=>{
    selecting=true;lock='MANUAL_PREVIEW';
    roi??={x:31,y:17,w:56,h:47};renderFrame();
  };
  el('auto-roi').onclick=()=>{
    selecting=false;roi=null;lock='CAPTURING';renderRoi();
    requestAnimationFrame(()=>{if (!selecting) renderFrame();});
  };
  el('clear-pins').onclick=()=>{pins=[];renderRoi();};
  el('fit-law').onchange=e=>{law=e.target.value;renderFrame();};
  imageModes.onclick=e=>{
    if (!e.target.dataset.image) return;
    mode=e.target.dataset.image;
    if (mode==='residual' && history) onSelect(null);
    renderFrame();
  };
  ref.onclick=()=>{const record=history??latest;if (record) setReference(record);};
  ref.oncontextmenu=e=>{e.preventDefault();if (reference) setReference(null);};
  if (reference) {
    ref.textContent='◆ 黄金基准 '+shotLabel(reference.id);
    imageModes.querySelector('[data-image="residual"]').disabled=false;
  }
  for (const [index,record] of records.entries()) addShot(record,records[index-1]);
  el('film-count').textContent=records.length+' 发';
  if (!records.length) shots.innerHTML='<span class="empty-film">运行单发或连续采集后，发次与执行版本会出现在这里。</span>';
  new ResizeObserver(drawImage).observe(viewport);
  select(null);
  return {accept,select,stream,seek(direction){
    if (!records.length) return;
    const index=history?records.indexOf(history):records.length;
    const target=index+direction;onSelect(target>=records.length?null:records[Math.max(0,target)]);
  },clearReference(){setReference(null);},snapshot(){
    if (!latest) return null;
    paintAbsorption(rawCanvas,fitByRecord(latest).absorption,'od');
    return {image:rawCanvas.toDataURL('image/png')};
  },visibility() {
    if (!document.hidden && !history) select(null);
    if (!document.hidden) flushTelemetry();
  }};
}
