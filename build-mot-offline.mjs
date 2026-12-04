import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {rollup} from 'rollup';
import {importMetaAssets} from '@web/rollup-plugin-import-meta-assets';

const contentTypes = {'.js':'text/javascript', '.svg':'image/svg+xml', '.wgsl':'text/plain', '.md':'text/plain;charset=utf-8'};

// 每个 Worker 独立打包。其着色器的 URL 在该 Worker 中创建，随 Worker 一起释放。
async function bundleScript(filename) {
  const bundle = await rollup({
    input:filename,
    plugins:[
      importMetaAssets({
        transform: (contents,assetPath) =>
          path.extname(assetPath) === '.js' ? bundleScript(assetPath) : contents,
      }),
      {
        name:'docq-offline-urls',
        resolveFileUrl({fileName}) { return '__docqOfflineURLs['+JSON.stringify(fileName)+']'; },
      },
    ],
  });
  try {
    const {output} = await bundle.generate({format:'es', inlineDynamicImports:true});
    const resources = {};
    const entry = output.find(file => file.type === 'chunk' && file.isEntry);
    for (const file of output) {
      if (file.type === 'chunk') continue;
      const type = contentTypes[path.extname(file.fileName)];
      if (!type) throw new Error('Unknown MOT resource type: '+file.fileName);
      resources[file.fileName] = [Buffer.from(file.source).toString('utf8'),type];
    }
    const prepare = 'const __docqOfflineURLs = Object.fromEntries(Object.entries('+
      JSON.stringify(resources)+').map(([name,[text,type]]) => [name,URL.createObjectURL(new Blob([text],{type}))]));\n';
    return prepare + entry.code;
  } finally {
    await bundle.close();
  }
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
    const code = await bundleScript(path.resolve(directory,tag[1]));
    const data = JSON.stringify(code).replaceAll('<','\\u003c');
    html = html.replace(tag[0],() => '<script type="module">await import(URL.createObjectURL(new Blob(['+
      data+'],{type:"text/javascript"})));</script>');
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
