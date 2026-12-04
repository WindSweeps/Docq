import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildMotPages} from './build-mot-offline.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const read = name => readFile(path.join(root,'dist',name),'utf8');
const icon = 'data:image/svg+xml;base64,'+Buffer.from(await read('favicon.svg')).toString('base64');
const sharedScripts = ['panels.js','dock-child.js','dock.js'];
const pages = [
  {id:'flir',entry:'flir.html',styles:[],scripts:['flir.js'],output:'FLIR-Camera.html'},
  {id:'hub',entry:'index.html',styles:['hub.css'],scripts:['core.js','hub-store.js','sequence-snapshot.js','hub.js'],output:'Atom-Studio.html'},
  {id:'sequence',entry:'sequence.html',styles:['styles.css'],scripts:['core.js','hub-store.js','sequence-snapshot.js','app.js'],output:'Sequence-Studio.html'},
  {id:'debug',entry:'debug.html',styles:['styles.css','debug.css'],scripts:['hub-store.js','core.js','debug-model.js','debug.js'],output:'Debug-Studio.html'},
  {id:'pdh',entry:'pdh.html',styles:['styles.css','pdh.css'],scripts:['hub-store.js','pdh-model.js','pdh.js'],output:'PDH-Lab.html'},
  {id:'mot',entry:'mot.html',styles:['mot.css'],scripts:['hub-store.js','mot.js'],output:'Yb-MOT-3D.html'},
  {id:'coupling',entry:'coupling.html',styles:['coupling.css'],scripts:['hub-store.js','coupling-model.js','coupling.js'],output:'Coupling-Lab.html'},
  {id:'workspace',entry:'workspace.html',styles:['workspace.css'],scripts:['hub-store.js','workspace.js'],output:'Workspace.html'},
  {id:'control',entry:'control.html',styles:['tokens.css','control.css'],scripts:['hub-store.js','control-model.js','control-imaging.js','control-timing.js','control-diagnostics.js','control.js'],output:'Docq-Control.html'}
];
const embeddedPages = {};
for (const page of pages) {
  let html = await read(page.entry);
  for (const name of [...page.styles,'dock.css']) {
    const css = await read(name);
    html = html.replace('<link rel="stylesheet" href="./'+name+'">',() => '<style>'+css+'</style>');
  }
  const sources = await Promise.all([...(page.id==='control'?[]:sharedScripts),...page.scripts].map(read));
  const code = sources.map(source => source.replace(/^export /gm,'').replace(/^import .* from ['"]\.\/[^'"]+['"];\r?\n/gm,'')).join('\n;\n');
  html = html.replace(/<script type="module" src="[^"]+"><\/script>/,() => '<script type="module">'+code.replace(/<\/script/gi,'<\\/script')+'</script>');
  html = html.replaceAll('./favicon.svg',icon);
  for (const link of pages) html = html.replaceAll('./'+link.entry,'./'+link.output);
  if (page.id === 'mot' || page.id === 'workspace') {
    const isMot = page.id === 'mot';
    const payload = isMot ? await buildMotPages(path.join(root,'dist')) : embeddedPages;
    const json = JSON.stringify(payload).replaceAll('<','\\u003c');
    const id = isMot ? 'mot-offline-pages' : 'offline-pages';
    html = html.replace('</body>',() => '<script type="application/json" id="'+id+'">'+json+'</script></body>');
  }
  if (page.id !== 'workspace') embeddedPages[page.id] = html;
  await writeFile(path.join(root,page.output),page.id==='control'?html.replaceAll('\r\n','\n'):html,'utf8');
  console.log(page.output);
}
