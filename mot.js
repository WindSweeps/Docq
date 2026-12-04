import {mountDock} from './dock.js';
import {inStudioWorkspace} from './dock-child.js';
import {studioPanels,studioViews} from './panels.js';
import {featurePublisher,hubRead,profileKey} from './hub-store.js';

{
  const root = document.getElementById('mot-workspace');
  const results = document.getElementById('mot-results');
  const embedded = inStudioWorkspace();
  const models = {
    blue:{id:'motBlue',surface:document.getElementById('mot-blue'),title:'399 nm 蓝 MOT',entry:'./yb-simulator/mot3d/index.html'},
    sequence:{id:'motSequence',surface:document.getElementById('mot-sequence'),title:'双色 MOT 实验时序',entry:'./yb-simulator/mot3d/sequence.html'},
    beams:{id:'motBeams',surface:document.getElementById('mot-beams'),title:'逐束光场 · Angled slower + 绿 MOT',entry:'./yb-simulator/mot3d/beams.html'}
  };
  const offline = document.getElementById('mot-offline-pages');
  const bundledPages = offline ? JSON.parse(offline.textContent) : null;
  const publishResult = featurePublisher('mot');
  const dock = mountDock({
    root,key:'mot',resetHost:document.getElementById('mot-layout'),layout:studioViews.mot.layout,
    panels:studioPanels.filter(panel => panel.feature === 'mot').map(panel =>
      ({...panel,element:document.querySelector(panel.selector)}))
  });
  const frameLayer = document.getElementById('mot-engines');
  const hostURL = new URL(document.baseURI);
  const parentOrigin = /^https?:$/.test(hostURL.protocol) ? hostURL.origin : '*';
  const initialMode = new URLSearchParams(location.search).get('mode');
  if (!embedded && Object.hasOwn(models,initialMode)) dock.reveal(models[initialMode].id,'motBlue');

  function textNode(tag,value) {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  }

  function displayResult(snapshot) {
    const fragment = document.createDocumentFragment();
    fragment.append(textNode('h2',snapshot.title));
    const at = new Date(snapshot.at);
    if (!Number.isNaN(at.getTime())) {
      const time = textNode('time','完成于 '+at.toLocaleString('zh-CN',{hour12:false}));
      time.dateTime = at.toISOString();
      fragment.append(time);
    }
    const summary = document.createElement('div');
    summary.className = 'mot-summary';
    for (const stat of snapshot.stats) summary.append(textNode('span',stat));
    fragment.append(summary);
    for (const plot of snapshot.plots || []) {
      if (!plot.src?.startsWith('data:image/')) continue;
      const figure = document.createElement('figure');
      figure.className = 'mot-figure';
      const image = document.createElement('img');
      image.alt = plot.name; image.src = plot.src;
      figure.append(textNode('figcaption',plot.name),image);
      fragment.append(figure);
    }
    if (snapshot.rows?.length) {
      const table = document.createElement('table');
      table.className = 'mot-conditions';
      for (const [label,value] of snapshot.rows) {
        const row = table.insertRow();
        const heading = textNode('th',label); heading.scope = 'row';
        row.append(heading,textNode('td',value));
      }
      fragment.append(textNode('h3','运行条件与读数'),table);
    }
    results.replaceChildren(fragment);
  }

  const last = hubRead(profileKey()+'snapshot.mot',null);
  if (last?.stats) displayResult(last);

  function createEngine(mode,model) {
    const frame = document.createElement('iframe');
    frame.className = 'mot-engine';
    frame.title = model.title;
    frame.name = 'atom-yb-'+mode;
    // The child uses WebGPU when available, with its original worker solver as fallback.
    if (bundledPages) frame.srcdoc = bundledPages[mode];
    else frame.src = model.entry;
    model.frame = frame;
    (embedded ? model.surface : frameLayer).append(frame);
    return frame;
  }

  // Dragging a tab rebuilds dock groups. Keep live workers, cameras and frame state in a
  // stationary iframe and move only its viewport. Workspace child slots already stay mounted.
  function syncViewports() {
    for (const [mode, model] of Object.entries(models)) {
      const rect = model.surface.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        if (model.frame) model.frame.hidden = true;
        continue;
      }
      const frame = model.frame || createEngine(mode,model);
      frame.hidden = false;
      if (embedded) continue;
      const floating = model.surface.closest('.dock-float');
      const z = floating ? getComputedStyle(floating).zIndex : '1';
      const resizeGrip = floating && !floating.classList.contains('dock-maximized');
      Object.assign(frame.style,{
        left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px',zIndex:z,
        clipPath:resizeGrip ? 'polygon(0 0,100% 0,100% calc(100% - 16px),calc(100% - 16px) 100%,0 100%)' : ''
      });
    }
  }

  let update = 0;
  function scheduleSync() {
    if (!update) update = requestAnimationFrame(() => {update = 0; syncViewports();});
  }
  const observer = new ResizeObserver(scheduleSync);
  for (const model of Object.values(models)) observer.observe(model.surface);
  root.addEventListener('dockchange',scheduleSync);
  window.addEventListener('scroll',scheduleSync,{capture:true,passive:true});
  window.addEventListener('resize',scheduleSync);
  window.addEventListener('message',event => {
    if (parentOrigin !== '*' && event.origin !== parentOrigin) return;
    const sender = Object.values(models).find(model => model.frame?.contentWindow === event.source);
    if (!sender) return;
    const message = event.data;
    if (message?.type === 'yb-mot-view' && Object.hasOwn(models,message.mode)) {
      dock.reveal(models[message.mode].id);
    } else if (message?.type === 'yb-mot-focus') {
      if (embedded) parent.postMessage({studioDock:'focus',id:sender.id},parentOrigin);
      else {dock.raiseFloat(sender.id);scheduleSync();}
    } else if (message?.type === 'yb-mot-result' && Array.isArray(message.snapshot?.stats)) {
      const snapshot = {...message.snapshot,at:Date.now()};
      displayResult(snapshot);
      publishResult(snapshot);
    }
  });
  scheduleSync();
}
