import {studioPanels} from './panels.js';

export function inStudioWorkspace() {
  return parent !== window && (window.name.startsWith('atom-workspace-') || new URLSearchParams(location.search).get('dock') === '1');
}

// One browsing context owns each experiment. Moving a viewport only changes its rectangle.
export function mountDockChild(feature) {
  const slots = new Map();
  const detachable = new Map();
  const parentOrigin = location.protocol === 'file:' || location.protocol === 'about:' ? '*' : location.origin;
  const send = (action, detail = {}) => parent.postMessage({studioDock:action, ...detail}, parentOrigin);
  document.documentElement.classList.add('embedded-studio');
  for (const panel of studioPanels.filter(item => item.feature === feature)) {
    const content = document.querySelector(panel.selector);
    if (!content) continue;
    const slot = document.createElement('div');
    slot.className = 'embedded-panel';
    slot.dataset.panel = panel.id;
    slot.hidden = true;
    if (panel.detachable) {
      const original = document.createComment(panel.title);
      content.before(original);
      detachable.set(panel.id,{content,original});
      document.body.append(slot);
    } else {
      content.before(slot);
      slot.append(content);
    }
    if (panel.id === 'seqRun') slot.append(document.querySelector('.statusbar'));
    for (let node = slot.parentElement; node && node !== document.body; node = node.parentElement) {
      node.classList.add('embedded-ancestor');
    }
    slots.set(panel.id,slot);
  }
  const localId = id => feature === 'debug' && id === 'settings' ? 'shotSettings' : id;
  window.addEventListener('message', event => {
    if (event.source !== parent || event.data?.studioDock !== 'geometry') return;
    if (parentOrigin !== '*' && event.origin !== parentOrigin) return;
    for (const [id, slot] of slots) {
      const rect = event.data.rects[id];
      const toolbar = detachable.get(id);
      if (toolbar) {
        if (rect && toolbar.content.parentElement !== slot) slot.append(toolbar.content);
        if (!rect && toolbar.content.parentElement === slot) toolbar.original.after(toolbar.content);
      }
      if (!rect) { slot.hidden = true; continue; }
      slot.hidden = false;
      const [x,y,w,h,z] = rect;
      Object.assign(slot.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px',zIndex:String(z)});
    }
  });
  document.addEventListener('pointerdown',event => {
    const slot = event.target.closest('.embedded-panel');
    if (slot) send('focus',{id:slot.dataset.panel});
  },true);
  document.addEventListener('focusin',event => {
    const slot = event.target.closest('.embedded-panel');
    if (slot) send('focus',{id:slot.dataset.panel});
  });
  document.addEventListener('click',event => {
    const anchor = event.target.closest('a[href]');
    if (!anchor || event.ctrlKey || event.metaKey || event.shiftKey || anchor.download || anchor.target === '_blank') return;
    const dest = new URL(anchor.href);
    const name = dest.pathname.split('/').pop().toLowerCase();
    const route = {'index.html':'hub','atom-studio.html':'hub','sequence.html':'sequence','sequence-studio.html':'sequence',
      'debug.html':'debug','debug-studio.html':'debug','pdh.html':'pdh','pdh-lab.html':'pdh',
      'mot.html':'mot','yb-mot-3d.html':'mot','flir.html':'flir','flir-camera.html':'flir','workspace.html':'mixed',
      'coupling.html':'coupling','coupling-lab.html':'coupling'}[name];
    if (!route || dest.origin !== new URL(document.baseURI).origin) return;
    event.preventDefault();
    send('navigate',{view:dest.searchParams.get('feature') || route});
  });
  const dialogObserver = new MutationObserver(() => send('modal',{open:Boolean(document.querySelector('dialog[open]'))}));
  for (const dialog of document.querySelectorAll('dialog')) dialogObserver.observe(dialog,{attributes:true,attributeFilter:['open']});
  const toast = document.querySelector('#toast');
  if (toast) new MutationObserver(() => {
    if (toast.classList.contains('visible')) send('notice',{message:toast.textContent});
  }).observe(toast,{attributes:true,attributeFilter:['class'],childList:true});
  send('ready');
  return {
    reveal:id => send('reveal',{id:localId(id)}),
    maximize:id => send('maximize',{id:localId(id)}),
    restore:() => send('restore')
  };
}
