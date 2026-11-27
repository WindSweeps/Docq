import {inStudioWorkspace,mountDockChild} from './dock-child.js';

// A workspace stores panel IDs and geometry. Each panel keeps its original DOM and listeners.
export function mountDock({root, key, panels, layout, resetHost}) {
  if (inStudioWorkspace()) return mountDockChild(key);
  const catalog = new Map(panels.map(panel => [panel.id, panel]));
  let storageKey = 'atom-studio.dock.v1.' + key;
  const group = id => ({tabs: [id], active: id});
  const limit = (value, min, max) => Math.max(min, Math.min(max, value));
  const el = (tag, className, label) => {
    const element = document.createElement(tag);
    element.className = className;
    if (label) element.textContent = label;
    return element;
  };
  const button = (className, label, action) => {
    const item = el('button', className, label);
    item.type = 'button';
    item.addEventListener('click', action);
    return item;
  };
  function initial(node) {
    if (typeof node === 'string') return group(node);
    if (node.tabs) return {tabs:[...node.tabs],active:node.active || node.tabs[0]};
    const sizes = node.children.map((_, i) => node.sizes?.[i] || 1);
    return {axis: node.axis, children: node.children.map(initial), sizes};
  }
  function defaults() {
    const tree = initial(layout);
    return {tree,floats:[],hidden:panels.filter(p => !find(p.id,tree)).map(p => p.id)};
  }
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (!saved) return defaults();
      const used = new Set();
      function claim(id) {
        if (!catalog.has(id) || used.has(id)) throw Error();
        used.add(id);
      }
      function validate(node) {
        if (Array.isArray(node.tabs)) {
          if (!node.tabs.length || !node.tabs.includes(node.active)) throw Error();
          node.tabs.forEach(claim);
          return;
        }
        if (!['row','column'].includes(node.axis) || node.children.length < 2 ||
            node.sizes.length !== node.children.length || !node.sizes.every(n => Number.isFinite(n) && n > 0)) throw Error();
        node.children.forEach(validate);
      }
      if (saved.tree) validate(saved.tree);
      saved.floats.forEach(f => {
        claim(f.id);
        if (![f.x,f.y,f.w,f.h].every(Number.isFinite) || f.w <= 0 || f.h <= 0) throw Error();
      });
      saved.hidden.forEach(claim);
      for (const p of panels) if (!used.has(p.id)) saved.hidden.push(p.id);
      return saved;
    } catch { return defaults(); }
  }
  let model = load();
  let zoom = null, popup = null, popupAnchor = null, pendingDrag = null;
  const bodies = new Map();
  root.classList.add('dock-root');
  const treeHost = el('div', 'dock-tree');
  const parking = el('div', 'dock-parking');
  parking.hidden = true;
  for (const {id, element, title} of panels) {
    const body = el('div', 'dock-body');
    body.setAttribute('role', 'tabpanel');
    body.setAttribute('aria-label', title);
    body.id = 'dock-body-' + key + '-' + id;
    body.append(element);
    bodies.set(id, body);
  }
  const layoutButton = button('dock-layout-button', '面板布局', () => layoutMenu());
  layoutButton.setAttribute('aria-haspopup', 'dialog');
  layoutButton.title = '显示面板或恢复初始布局';
  const toolsBar = el('div', 'dock-tools');
  (resetHost || toolsBar).append(layoutButton);
  if (['sequence','debug','pdh'].includes(key)) {
    const workspaceLink = el('a','dock-workspace-link','联合工作区');
    workspaceLink.href = './workspace.html?feature=' + key;
    (resetHost || toolsBar).append(workspaceLink);
  }
  root.replaceChildren(...(resetHost ? [] : [toolsBar]), treeHost, parking);
  const floatHost = el('div', 'dock-floats');
  root.append(floatHost);
  const ghost = el('div', 'dock-ghost');
  const preview = el('div', 'dock-preview');
  const hint = el('span', 'dock-preview-label');
  preview.append(hint);
  ghost.hidden = preview.hidden = true;
  document.body.append(ghost, preview);
  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(model)); } catch {}
  }
  function find(id, node = model.tree) {
    if (!node) return null;
    if (node.tabs) return node.tabs.includes(id) ? node : null;
    for (const child of node.children) { const match = find(id, child); if (match) return match; }
    return null;
  }
  function firstId(node) {
    if (!node) return null;
    return node.tabs ? node.active : firstId(node.children[0]);
  }
  function removeFrom(node, id) {
    if (!node) return null;
    if (node.tabs) {
      const idx = node.tabs.indexOf(id);
      if (idx >= 0) {
        node.tabs.splice(idx, 1);
        if (node.active === id) node.active = node.tabs[Math.min(idx, node.tabs.length - 1)];
      }
      return node.tabs.length ? node : null;
    }
    for (let i = node.children.length - 1; i >= 0; i--) {
      const next = removeFrom(node.children[i], id);
      if (next) node.children[i] = next;
      else { node.children.splice(i, 1); node.sizes.splice(i, 1); }
    }
    return node.children.length === 1 ? node.children[0] : node.children.length ? node : null;
  }
  function detach(id) {
    model.tree = removeFrom(model.tree, id);
    model.floats = model.floats.filter(f => f.id !== id);
    model.hidden = model.hidden.filter(p => p !== id);
    zoom = null;
  }
  function replaceNode(node, target, next) {
    if (node === target) return next;
    if (node.children) node.children = node.children.map(child => replaceNode(child, target, next));
    return node;
  }
  const directions = {left:'左侧', right:'右侧', top:'上方', bottom:'下方', center:'合并为标签'};
  function place(id, targetId, side) {
    const origin = find(id);
    if (origin && origin === find(targetId)) {
      if (side === 'center' || origin.tabs.length < 2) { reveal(id); return; }
      targetId = origin.tabs.find(other => other !== id);
    }
    detach(id);
    const target = find(targetId) || find(firstId(model.tree));
    if (!target) model.tree = group(id);
    else if (side === 'center') { target.tabs.push(id); target.active = id; }
    else {
      const before = side === 'left' || side === 'top';
      const fresh = group(id);
      const split = {axis: side === 'left' || side === 'right' ? 'row' : 'column',
        children: before ? [fresh,target] : [target,fresh], sizes: [1,1]};
      model.tree = replaceNode(model.tree, target, split);
    }
    commit();
  }
  function floatBounds(f) {
    const w = limit(f.w, Math.min(210,innerWidth-12), innerWidth-12);
    const h = limit(f.h, Math.min(132,innerHeight-12), innerHeight-12);
    return {w,h,x:limit(f.x,6,innerWidth-w-6),y:limit(f.y,6,innerHeight-h-6)};
  }
  function floatPanel(id, x, y) {
    const current = model.floats.find(f => f.id === id);
    const bounds = floatBounds({x,y,w:current?.w || Math.min(520,innerWidth*.7),h:current?.h || Math.min(400,innerHeight*.55)});
    detach(id);
    model.floats.push({id,...bounds});
    commit();
  }
  function closeMenu() {
    if (popupAnchor) popupAnchor.setAttribute('aria-expanded','false');
    popup?.remove(); popup = popupAnchor = null;
  }
  function openMenu(anchor, title) {
    closeMenu(); popupAnchor = anchor;
    anchor.setAttribute('aria-expanded','true');
    const box = popup = el('div','dock-menu');
    box.setAttribute('role','dialog'); box.setAttribute('aria-label',title);
    box.append(el('strong','dock-menu-heading',title));
    document.body.append(box);
    return box;
  }
  function positionMenu(anchor) {
    const rect = anchor.getBoundingClientRect();
    popup.style.left = limit(rect.right-popup.offsetWidth,6,innerWidth-popup.offsetWidth-6)+'px';
    popup.style.top = limit(rect.bottom+5,6,innerHeight-popup.offsetHeight-6)+'px';
    popup.querySelector('button,select')?.focus({preventScroll:true});
  }
  function menuAction(box,label,fn) {
    const item = button('dock-menu-action',label,() => { closeMenu(); fn(); });
    box.append(item);
  }
  function layoutMenu() {
    if (popupAnchor === layoutButton) { closeMenu(); return; }
    const box = openMenu(layoutButton,'工作区面板');
    let heading;
    for (const {id,title,section} of panels) {
      if (section && section !== heading) {
        box.append(el('span','dock-menu-caption',section));
        heading = section;
      }
      const visible = !model.hidden.includes(id);
      const toggle = button('dock-menu-action dock-check',title,() => {
        closeMenu(); if (visible) hide(id); else reveal(id);
      });
      toggle.setAttribute('role','checkbox');
      toggle.setAttribute('aria-checked',String(visible));
      box.append(toggle);
    }
    box.append(el('hr','dock-menu-rule'));
    menuAction(box,'恢复默认布局',() => {model = defaults(); zoom = null; commit();});
    positionMenu(layoutButton);
  }
  function hide(id) { detach(id); model.hidden.push(id); commit(); }
  function panelMenu(anchor,id) {
    if (popupAnchor === anchor) { closeMenu(); return; }
    const box = openMenu(anchor,catalog.get(id).title);
    const floating = model.floats.some(f => f.id === id);
    menuAction(box,zoom === id ? '还原面板大小' : '最大化面板',() => zoom === id ? restore() : maximize(id));
    if (floating) menuAction(box,'停靠回工作区',() => place(id,firstId(model.tree),'right'));
    else menuAction(box,'浮动面板',() => {
      const r = bodies.get(id).getBoundingClientRect(); floatPanel(id,r.x+20,r.y);
    });
    const targets = panels.filter(p => p.id !== id && find(p.id));
    if (targets.length) {
      box.append(el('hr','dock-menu-rule'),el('span','dock-menu-caption','停靠到面板'));
      const select = el('select','dock-target-select');
      select.setAttribute('aria-label','停靠目标');
      for (const p of targets) { const opt = el('option','',p.title);opt.value=p.id;select.append(opt); }
      const choices = el('div','dock-choices');
      for (const [side,label] of Object.entries(directions)) menuAction(choices,label,() => place(id,select.value,side));
      box.append(select,choices);
    }
    box.append(el('hr','dock-menu-rule'));
    menuAction(box,'隐藏面板',() => hide(id));
    positionMenu(anchor);
  }
  document.addEventListener('pointerdown',event => {
    if (popup && !popup.contains(event.target) && !popupAnchor.contains(event.target)) closeMenu();
  });
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape') {
      if (pendingDrag) pendingDrag.cancel();
      else if (popup) {const anchor = popupAnchor;closeMenu();anchor?.focus();}
      else if (zoom) restore();
    }
  });
  function reveal(id, targetId) {
    if (!catalog.has(id)) return;
    if (model.hidden.includes(id)) { place(id,targetId || firstId(model.tree),'center'); return; }
    const stack = find(id);
    if (stack) stack.active = id;
    if (zoom && zoom !== id) zoom = null;
    const index = model.floats.findIndex(f => f.id === id);
    if (index >= 0) model.floats.push(...model.floats.splice(index,1));
    commit();
    if (matchMedia('(max-width:760px)').matches) bodies.get(id).parentElement.scrollIntoView({block:'nearest'});
  }
  function maximize(id) {
    if (!catalog.has(id)) return;
    if (model.hidden.includes(id)) reveal(id);
    if (find(id)) find(id).active = id;
    zoom = id; render();
  }
  function restore() { zoom = null; render(); }
  function commit() { save(); render(); }
  function hitTest(x,y,id) {
    const element = document.elementFromPoint(x,y);
    if (!model.tree && treeHost.contains(element)) {
      return {side:'center',target:null,rect:treeHost.getBoundingClientRect(),empty:true};
    }
    const area = element?.closest('.dock-group');
    if (!area || !treeHost.contains(area)) return null;
    const rect = area.getBoundingClientRect();
    const tx = (x-rect.left)/rect.width, ty = (y-rect.top)/rect.height;
    const edges = [['left',tx],['right',1-tx],['top',ty],['bottom',1-ty]].sort((a,b) => a[1]-b[1]);
    const side = edges[0][1] < .26 ? edges[0][0] : 'center';
    const target = area.dataset.active;
    if (find(id) === find(target) && find(id)?.tabs.length === 1) return {same:true,rect};
    return {side,target,rect};
  }
  function showDrop(hit) {
    preview.hidden = !hit || !!hit.same;
    if (preview.hidden) return;
    let {x,y,width,height} = hit.rect;
    if (['left','right'].includes(hit.side)) {width /= 2; if(hit.side==='right') x+=width;}
    if (['top','bottom'].includes(hit.side)) {height /= 2; if(hit.side==='bottom') y+=height;}
    Object.assign(preview.style,{left:x+'px',top:y+'px',width:width+'px',height:height+'px'});
    hint.textContent = hit.empty ? '停靠到工作区' : hit.side === 'center' ? directions.center : '停靠在'+directions[hit.side];
  }
  function startDrag(event,id,handle) {
    if (event.button !== 0 || pendingDrag) return;
    const {clientX:sx,clientY:sy,pointerId} = event;
    const floating = handle.closest('.dock-float');
    const rect = handle.closest('.dock-group').getBoundingClientRect();
    let moved = false;
    function move(e) {
      if (e.pointerId !== pointerId) return;
      if (!moved && Math.hypot(e.clientX-sx,e.clientY-sy) < 6) return;
      if (!moved) {
        moved = true; closeMenu(); ghost.hidden = false;
        document.body.classList.add('dock-dragging');
        if (floating) floating.classList.add('dock-in-drag');
      }
      const hit = e.shiftKey ? null : hitTest(e.clientX,e.clientY,id);
      ghost.textContent = catalog.get(id).title + (hit ? '' : ' · 浮动');
      ghost.style.left = limit(e.clientX+14,4,innerWidth-ghost.offsetWidth-4)+'px';
      ghost.style.top = limit(e.clientY+14,4,innerHeight-ghost.offsetHeight-4)+'px';
      showDrop(hit);
    }
    function cleanup() {
      window.removeEventListener('pointermove',move,true);
      window.removeEventListener('pointerup',end,true);
      window.removeEventListener('pointercancel',cancel,true);
      window.removeEventListener('blur',cancel);
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      document.body.classList.remove('dock-dragging');
      floating?.classList.remove('dock-in-drag');
      preview.hidden = ghost.hidden = true; pendingDrag = null;
    }
    function cancel(){ cleanup(); }
    function end(e) {
      if (e.pointerId !== pointerId) return;
      const hit = moved && !e.shiftKey && hitTest(e.clientX,e.clientY,id);
      cleanup();
      if (!moved) return;
      if (hit?.same) return;
      if (hit) place(id,hit.target,hit.side);
      else floatPanel(id,e.clientX-Math.min(sx-rect.x,180),e.clientY-Math.min(sy-rect.y,24));
    }
    pendingDrag = {cancel};
    handle.setPointerCapture(pointerId);
    window.addEventListener('pointermove',move,true);
    window.addEventListener('pointerup',end,true);
    window.addEventListener('pointercancel',cancel,true);
    window.addEventListener('blur',cancel);
  }
  function createGroup(stack, floating = false) {
    const frame = el('div','dock-group');
    frame.dataset.active = stack.active;
    const bar = el('div','dock-bar');
    const tabs = el('div','dock-tabs');
    tabs.setAttribute('role','tablist');
    for (const id of stack.tabs) {
      const tab = button('dock-tab',catalog.get(id).title,() => { if (stack.active !== id) reveal(id); });
      if (catalog.get(id).feature) tab.dataset.feature = catalog.get(id).feature;
      tab.setAttribute('role','tab');
      tab.setAttribute('aria-controls',bodies.get(id).id);
      tab.setAttribute('aria-selected',String(stack.active === id));
      tab.title = '拖到面板边缘分栏，拖到中央合并标签，按住 Shift 拖动可自由浮动';
      tab.addEventListener('pointerdown',event => startDrag(event,id,tab));
      tab.addEventListener('keydown',event => {
        if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const delta = event.key==='ArrowLeft' ? -1 : 1;
        const next = stack.tabs[(stack.tabs.indexOf(id)+delta+stack.tabs.length)%stack.tabs.length];
        reveal(next); bodies.get(next).parentElement.querySelector('[aria-selected="true"]').focus();
      });
      tabs.append(tab);
      const body = bodies.get(id); body.hidden = stack.active !== id;
      frame.append(body);
    }
    const grip = el('div','dock-grip'); grip.title = '拖动当前面板';
    grip.addEventListener('pointerdown',e => startDrag(e,stack.active,grip));
    const more = button('dock-more','⋯',() => panelMenu(more,stack.active));
    more.setAttribute('aria-label',catalog.get(stack.active).title+'面板菜单');
    more.setAttribute('aria-haspopup','dialog');
    bar.append(tabs,grip,more); frame.prepend(bar);
    if (zoom === stack.active) frame.classList.add('dock-maximized');
    if (floating) frame.classList.add('dock-float');
    return frame;
  }
  function splitter(parent,index,items) {
    const row = parent.axis === 'row';
    const handle = el('div','dock-divider'); handle.tabIndex = 0;
    handle.setAttribute('role','separator');
    handle.setAttribute('aria-label',row?'调整左右面板宽度':'调整上下面板高度');
    handle.setAttribute('aria-orientation',row?'vertical':'horizontal');
    function setPair(a,b,delta,span) {
      if (span <= 0) return;
      const min = Math.min(80,span*.25)/span*(a+b);
      parent.sizes[index] = limit(a+delta/span*(a+b),min,a+b-min);
      parent.sizes[index+1] = a+b-parent.sizes[index];
      for (const i of [index,index+1]) items[i].style.flexGrow = parent.sizes[i];
      handle.setAttribute('aria-valuenow',Math.round(parent.sizes[index]/(a+b)*100));
    }
    const length = node => node.getBoundingClientRect()[row?'width':'height'];
    handle.setAttribute('aria-valuenow',Math.round(100*parent.sizes[index]/(parent.sizes[index]+parent.sizes[index+1])));
    handle.addEventListener('pointerdown',e => {
      if (e.button!==0) return;
      e.preventDefault();handle.setPointerCapture(e.pointerId);
      const a=parent.sizes[index],b=parent.sizes[index+1],span=length(items[index])+length(items[index+1]);
      const axis=row?'clientX':'clientY',start=e[axis];
      const move=ev=>setPair(a,b,ev[axis]-start,span);
      handle.addEventListener('pointermove',move);
      handle.addEventListener('lostpointercapture',()=>{handle.removeEventListener('pointermove',move);save();},{once:true});
    });
    handle.addEventListener('keydown',e => {
      const keys=row?['ArrowLeft','ArrowRight']:['ArrowUp','ArrowDown'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      setPair(parent.sizes[index],parent.sizes[index+1],keys[0]===e.key?-20:20,length(items[index])+length(items[index+1])); save();
    });
    return handle;
  }
  function drawNode(node) {
    if (node.tabs) return createGroup(node);
    const container = el('div','dock-split dock-'+node.axis);
    const items = node.children.map(drawNode);
    items.forEach((item,index) => {
      if (index) container.append(splitter(node,index-1,items));
      item.style.flexGrow = node.sizes[index];
      container.append(item);
    });
    return container;
  }
  function setFloatStyle(frame,f) {
    const {x,y,w,h} = floatBounds(f);
    Object.assign(frame.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
  }
  function raiseFloat(id) {
    const index = model.floats.findIndex(f => f.id === id);
    if (index < 0 || index === model.floats.length-1) return;
    model.floats.push(...model.floats.splice(index,1));
    for (const frame of floatHost.children) frame.style.zIndex = 400 + model.floats.findIndex(f => f.id === frame.dataset.active);
    save();
    root.dispatchEvent(new Event('dockchange'));
  }
  function drawFloat(f) {
    const frame = createGroup(group(f.id),true);
    setFloatStyle(frame,f);
    frame.addEventListener('pointerdown',() => raiseFloat(f.id),true);
    const resize = el('div','dock-float-size');
    resize.title = '调整浮动面板大小';
    resize.addEventListener('pointerdown',event => {
      if (event.button !== 0) return;
      resize.setPointerCapture(event.pointerId); event.preventDefault();
      const r=frame.getBoundingClientRect();
      function moving(e) {
        f.w=limit(r.width+e.clientX-event.clientX,Math.min(210,innerWidth-r.x-6),innerWidth-r.x-6);
        f.h=limit(r.height+e.clientY-event.clientY,Math.min(132,innerHeight-r.y-6),innerHeight-r.y-6);
        setFloatStyle(frame,f);
      }
      resize.addEventListener('pointermove',moving);
      resize.addEventListener('lostpointercapture',()=>{resize.removeEventListener('pointermove',moving);save();},{once:true});
    });
    frame.append(resize);
    return frame;
  }
  function render() {
    closeMenu();
    for (const id of model.hidden) {const body = bodies.get(id);body.hidden = true;parking.append(body);}
    if (model.tree) treeHost.replaceChildren(drawNode(model.tree));
    else {
      const empty = el('div','dock-empty','工作区没有停靠的面板');
      empty.append(button('dock-layout-button','恢复默认布局',() => {model=defaults();zoom=null;commit();}));
      treeHost.replaceChildren(empty);
    }
    floatHost.replaceChildren(...model.floats.map((f,i) => {const frame=drawFloat(f);frame.style.zIndex=400+i;return frame;}));
    treeHost.classList.toggle('dock-zooming',Boolean(zoom && find(zoom)));
    root.dispatchEvent(new Event('dockchange'));
  }
  window.addEventListener('resize',() => {
    for (const frame of floatHost.children) setFloatStyle(frame,model.floats.find(f => f.id===frame.dataset.active));
    closeMenu();
  });
  render();
  function selectLayout(nextKey, nextLayout) {
    pendingDrag?.cancel();
    layout = nextLayout;
    storageKey = 'atom-studio.dock.v1.' + nextKey;
    model = load();
    zoom = null;
    render();
  }
  return {reveal,maximize,restore,raiseFloat,selectLayout};
}
