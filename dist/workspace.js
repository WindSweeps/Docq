import {studioPanels,studioViews} from './panels.js';
import {mountDock} from './dock.js';
import {features,profileKey,hubRead,hubWrite} from './hub-store.js';

const surface = document.querySelector('#surface');
const viewsBar = document.querySelector('#views');
const addButton = document.querySelector('#add-panel');
const profile = profileKey();
const url = new URL(location.href);
const initialView = url.searchParams.get('feature') || hubRead(profile+'workspace-view','mixed');
let view = Object.hasOwn(studioViews,initialView) ? initialView : 'mixed';
let focusedPanel = null;
const definitions = new Map(studioPanels.map(panel => [panel.id,panel]));
const engines = new Map();
const slots = new Map();
const savedPages = document.querySelector('#offline-pages');
const offlinePages = savedPages ? JSON.parse(savedPages.textContent) : null;
const layoutKey = name => profile+'workspace.'+name;
// Keep arrangements saved by the earlier two-branch workspace on the first visit.
function importJointLayout() {
  const previous = hubRead(profile+'dock',null);
  if (!previous) return;
  const seen = new Set();
  function convert(node) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node.tabs)) {
      const tabs = node.tabs.filter(id => {
        if (!definitions.has(id) || seen.has(id)) return false;
        seen.add(id); return true;
      });
      return tabs.length ? {tabs,active:tabs.includes(node.active)?node.active:tabs[0]} : null;
    }
    const first=convert(node.a),second=convert(node.b);
    if (!first || !second) return first || second;
    const ratio=Number.isFinite(node.ratio) ? Math.min(.95,Math.max(.05,node.ratio)) : .5;
    return {axis:node.vertical?'column':'row',children:[first,second],sizes:[ratio,1-ratio]};
  }
  try {
    const key = 'atom-studio.dock.v1.'+layoutKey('mixed');
    if (localStorage.getItem(key)) return;
    const tree = convert(previous);
    if (tree) localStorage.setItem(key,JSON.stringify({tree,floats:[],hidden:studioPanels.filter(p=>!seen.has(p.id)).map(p=>p.id)}));
  } catch {}
}
importJointLayout();
const catalog = studioPanels.map(panel => {
  const element = document.createElement('div');
  element.className = 'workspace-slot';
  element.dataset.panel = panel.id;
  slots.set(panel.id,element);
  return {...panel,element,section:studioViews[panel.feature].title};
});
const workspace = mountDock({root:surface,key:layoutKey(view),panels:catalog,
  layout:studioViews[view].layout,resetHost:document.querySelector('#workspace-actions')});

function setView(name) {
  if (!Object.hasOwn(studioViews,name)) return;
  if (view !== name) {
    view = name;
    focusedPanel = null;
    workspace.selectLayout(layoutKey(view),studioViews[view].layout);
  }
  hubWrite(profile+'workspace-view',view);
  if (Object.hasOwn(features,view)) hubWrite(profile+'focus',view);
  url.searchParams.set('feature',view);
  if(location.protocol !== 'file:') history.replaceState(null,'',url);
  updateViewControls();
}
function updateViewControls() {
  for (const button of viewsBar.children) button.setAttribute('aria-current',String(button.dataset.view === view));
  document.querySelector('#view-name').textContent = studioViews[view].title;
  document.title = studioViews[view].title + ' · Atom Studio 实验工作区';
}
for (const [name,settings] of Object.entries(studioViews)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.view = name;
  button.textContent = settings.title;
  button.addEventListener('click',() => setView(name));
  viewsBar.append(button);
}
document.querySelector('#workspace-profile').textContent = hubRead('active','本地账号');
if (url.searchParams.has('feature') && Object.hasOwn(features,view)) hubWrite(profile+'focus',view);
updateViewControls();

// Keep the feature frame mounted for the life of the workspace, including when its last panel closes.
function engineFor(name) {
  if (engines.has(name)) return engines.get(name);
  const frame = document.createElement('iframe');
  frame.name = 'atom-workspace-'+name;
  frame.className = 'workspace-engine';
  frame.title = studioViews[name].title+'实验面板';
  if (offlinePages) frame.srcdoc = offlinePages[name];
  else frame.src = (features[name]?.href || './index.html')+'?dock=1';
  const engine = {frame,ready:false,modal:false,lastGeometry:''};
  engines.set(name,engine);
  document.querySelector('#engines').append(frame);
  return engine;
}
function noteFocus(id) {
  const panel = definitions.get(id);
  if (!panel) return;
  focusedPanel = id;
  if (panel.feature !== 'hub' && hubRead(profile+'focus') !== panel.feature) hubWrite(profile+'focus',panel.feature);
  workspace.raiseFloat(id);
}

// Subtract higher floating windows so the frontmost title, resize grip and content all get the pointer.
function exposedRectangles(rect, cover) {
  const [x,y,w,h] = rect;
  const left = Math.max(x,cover.left), top = Math.max(y,cover.top);
  const right = Math.min(x+w,cover.right), bottom = Math.min(y+h,cover.bottom);
  if (left >= right || top >= bottom) return [rect];
  return [[x,y,w,top-y],[x,bottom,w,y+h-bottom],[x,top,left-x,bottom-top],[right,top,x+w-right,bottom-top]]
    .filter(part => part[2]>0 && part[3]>0);
}
let pendingLayout = 0;
function scheduleLayout() {
  if (!pendingLayout) pendingLayout = requestAnimationFrame(syncGeometry);
}
function syncGeometry() {
  pendingLayout = 0;
  const floatFrames = [...document.querySelectorAll('.dock-float')].map(node => ({
    node, rect:node.getBoundingClientRect(),z:Number(getComputedStyle(node).zIndex)
  }));
  const surfaces = new Map();
  let visibleCount = 0;
  for (const [id,slot] of slots) {
    const rect = slot.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    visibleCount++;
    const feature = definitions.get(id).feature;
    engineFor(feature);
    const geometry = surfaces.get(feature) || {rects:{},paths:[]};
    surfaces.set(feature,geometry);
    const owner = floatFrames.find(f => f.node.contains(slot));
    const z = owner?.z || 0;
    const coordinates = [rect.x,rect.y,rect.width,rect.height];
    geometry.rects[id] = [...coordinates,z];
    let visible = [coordinates];
    for (const cover of floatFrames) {
      if (cover.z > z) visible = visible.flatMap(part => exposedRectangles(part,cover.rect));
    }
    if (owner && !owner.node.classList.contains('dock-maximized')) {
      const grip = owner.node.querySelector('.dock-float-size').getBoundingClientRect();
      visible = visible.flatMap(part => exposedRectangles(part,grip));
    }
    for (const [x,y,w,h] of visible) geometry.paths.push('M'+x+' '+y+'h'+w+'v'+h+'h-'+w+'Z');
  }
  for (const [name,engine] of engines) {
    const {rects,paths} = surfaces.get(name) || {rects:{},paths:[]};
    engine.frame.style.clipPath = engine.modal ? 'none' : paths.length ? 'path("'+paths.join(' ')+'")' : 'inset(100%)';
    engine.frame.style.zIndex = engine.modal ? '2147483003' : '';
    const serialized = JSON.stringify(rects);
    if (engine.ready && engine.lastGeometry !== serialized) {
      engine.lastGeometry = serialized;
      engine.frame.contentWindow.postMessage({studioDock:'geometry',rects},location.protocol === 'file:' ? '*' : location.origin);
    }
  }
  document.querySelector('#panel-count').textContent = visibleCount+' 个面板可见';
}
const observer = new ResizeObserver(scheduleLayout);
for (const slot of slots.values()) observer.observe(slot);
surface.addEventListener('dockchange',scheduleLayout);
window.addEventListener('resize',scheduleLayout);
window.addEventListener('scroll',scheduleLayout,{passive:true,capture:true});
document.addEventListener('pointerdown',event => {
  const tab = event.target.closest('.dock-tab');
  if (tab) noteFocus(document.getElementById(tab.getAttribute('aria-controls'))?.firstElementChild?.dataset.panel);
  if (event.target.closest('.dock-divider,.dock-float-size')) document.body.classList.add('workspace-sizing');
},true);
window.addEventListener('lostpointercapture',() => document.body.classList.remove('workspace-sizing'),true);
window.addEventListener('blur',() => document.body.classList.remove('workspace-sizing'));
let noticeTimer;
window.addEventListener('message',event => {
  if (location.protocol !== 'file:' && event.origin !== location.origin) return;
  const source = [...engines].find(([,engine]) => engine.frame.contentWindow === event.source);
  if (!source || !event.data?.studioDock) return;
  const [feature,engine] = source;
  const {studioDock:action,id} = event.data;
  if (action === 'ready') { engine.ready = true; engine.lastGeometry = ''; scheduleLayout(); }
  if (action === 'modal') { engine.modal = event.data.open === true; scheduleLayout(); }
  if (action === 'navigate') setView(event.data.view);
  if (action === 'restore') workspace.restore();
  if (action === 'notice' && typeof event.data.message === 'string') {
    const notice = document.querySelector('#workspace-notice');
    clearTimeout(noticeTimer);
    notice.textContent = event.data.message; notice.hidden = false;
    noticeTimer = setTimeout(() => {notice.hidden=true;},3000);
  }
  if (definitions.get(id)?.feature !== feature) return;
  if (action === 'focus') { closePicker(); noteFocus(id); }
  if (action === 'reveal') workspace.reveal(id,focusedPanel);
  if (action === 'maximize') workspace.maximize(id);
});

const picker = document.createElement('div');
picker.className = 'panel-picker';
picker.hidden = true;
picker.setAttribute('role','dialog');
picker.setAttribute('aria-label','添加实验面板');
const search = document.createElement('input');
search.placeholder = '搜索面板或实验功能…';
search.setAttribute('aria-label','搜索面板');
const list = document.createElement('div');
list.className = 'picker-list';
picker.append(search,list);
document.body.append(picker);
function closePicker() {
  picker.hidden = true;
  addButton.setAttribute('aria-expanded','false');
}
function renderChoices() {
  const query = search.value.trim().toLowerCase();
  list.replaceChildren();
  let lastFeature;
  for (const panel of studioPanels) {
    const label = studioViews[panel.feature].title;
    if (!(label+panel.title).toLowerCase().includes(query)) continue;
    if (lastFeature !== panel.feature) {
      const heading = document.createElement('h2');
      heading.textContent = label; list.append(heading); lastFeature = panel.feature;
    }
    const option = document.createElement('button');
    option.type = 'button'; option.className = 'panel-choice'; option.dataset.feature = panel.feature;
    option.textContent = panel.title;
    option.addEventListener('click',() => {
      closePicker(); workspace.reveal(panel.id,focusedPanel); noteFocus(panel.id);
    });
    list.append(option);
  }
  if (!list.childElementCount) {
    const empty = document.createElement('p'); empty.textContent = '没有匹配的面板'; list.append(empty);
  }
}
function openPicker() {
  if (!picker.hidden) { closePicker(); return; }
  search.value=''; renderChoices(); picker.hidden = false;
  addButton.setAttribute('aria-expanded','true');
  const r = addButton.getBoundingClientRect();
  picker.style.left = Math.max(8,Math.min(innerWidth-picker.offsetWidth-8,r.right-picker.offsetWidth))+'px';
  picker.style.top = Math.max(8,Math.min(innerHeight-picker.offsetHeight-8,r.bottom+5))+'px';
  search.focus();
}
search.addEventListener('input',renderChoices);
addButton.addEventListener('click',openPicker);
document.addEventListener('pointerdown',e => {if (!picker.hidden && !picker.contains(e.target) && !addButton.contains(e.target)) closePicker();});
document.addEventListener('keydown',e => {if (e.key==='Escape' && !picker.hidden) {closePicker();addButton.focus();}});
window.addEventListener('resize',closePicker);
scheduleLayout();
