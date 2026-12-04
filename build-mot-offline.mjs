import {readFile} from 'node:fs/promises';
import path from 'node:path';

// Preserve the simulator's native module boundaries. Dedicated workers and the
// scene's lazy import need real module URLs even when the page runs from file:.
async function moduleGraph(entry) {
  const ids = new Map();
  const pending = new Set();
  const modules = [];
  async function visit(filename) {
    if (ids.has(filename)) return ids.get(filename);
    if (pending.has(filename)) throw new Error('Circular MOT module dependency: '+filename);
    pending.add(filename);
    const source = await readFile(filename,'utf8');
    const refs = [];
    // The vendored modules use literal relative paths for static imports,
    // import('./render.js'), and new Worker(new URL('./worker.js', ...)).
    const specifiers = /\b(?:from\s*|import\s*(?:\(\s*)?|new\s+URL\(\s*)(['"])(\.{1,2}\/[^'"\r\n]+\.js)\1/g;
    for (const match of source.matchAll(specifiers)) {
      const specifier = match[2];
      const offset = match.index + match[0].length - specifier.length - 1;
      const dependency = await visit(path.resolve(path.dirname(filename),specifier));
      refs.push([offset,specifier.length,dependency]);
    }
    pending.delete(filename);
    const id = modules.length;
    ids.set(filename,id);
    modules.push({source,refs});
    return id;
  }
  await visit(entry);
  return modules;
}

// Serialized into each simulator document by the build. Blob URLs live for the
// document's lifetime, which also covers workers started on later runs.
async function startMotModules(modules) {
  const urls = [];
  for (const {source,refs} of modules) {
    let cursor = 0;
    const parts = [];
    for (const [offset,length,dependency] of refs) {
      parts.push(source.slice(cursor,offset),urls[dependency]);
      cursor = offset+length;
    }
    parts.push(source.slice(cursor));
    urls.push(URL.createObjectURL(new Blob(parts,{type:'text/javascript'})));
  }
  await import(urls[urls.length-1]);
}

async function buildMotPage(directory,name) {
  let html = await readFile(path.join(directory,name),'utf8');
  const usesDockview = html.includes('href="./vendor/dockview/dockview.css"');
  for (const link of [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)]) {
    const css = await readFile(path.resolve(directory,link[1]),'utf8');
    html = html.replace(link[0],() => '<style>'+css+'</style>');
  }
  const file = /<script type="module" src="([^"]+)"[^>]*><\/script>/g;
  for (const tag of [...html.matchAll(file)]) {
    const modules = await moduleGraph(path.resolve(directory,tag[1]));
    const data = JSON.stringify(modules).replaceAll('<','\\u003c');
    html = html.replace(tag[0],() => '<script type="module">await ('+startMotModules.toString()+')('+data+');</script>');
  }
  const documents = {};
  for (const match of html.matchAll(/href="(\.\/[^"]+\.md)"/g)) {
    documents[match[1]] = await readFile(path.resolve(directory,match[1]),'utf8');
  }
  if (Object.keys(documents).length) {
    const data = JSON.stringify(documents).replaceAll('<','\\u003c');
    const linkDocuments = `const documents = ${data};
      for (const link of document.querySelectorAll('a[href$=".md"]')) {
        const text = documents[link.getAttribute('href')];
        if (text) link.href = URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
      }`;
    html = html.replace('</body>',() => '<script type="module">'+linkDocuments+'</script></body>');
  }
  const notices = [await readFile(path.resolve(directory,'../anatomy-demo/vendor/THREE-LICENSE.txt'),'utf8')];
  if (usesDockview) notices.push(await readFile(path.join(directory,'vendor/dockview/LICENSE'),'utf8'));
  html = html.replace('</head>',() => '<script type="application/json" id="vendor-licenses">'+
    JSON.stringify(notices).replaceAll('<','\\u003c')+'</script></head>');
  return html;
}

export async function buildMotPages(dist) {
  const directory = path.join(dist,'yb-simulator','mot3d');
  const [blue,sequence,beams] = await Promise.all(
    ['index.html','sequence.html','beams.html'].map(name => buildMotPage(directory,name))
  );
  return {blue,sequence,beams};
}
