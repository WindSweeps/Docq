import { windfreakRoute } from './windfreak-route.mjs';
import { flirRoute } from './flir-route.mjs';
import { couplingRoute } from './coupling-route.mjs';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === '/api/windfreak') { await windfreakRoute(req,res); return; }
    if (pathname === '/api/flir') { await flirRoute(req,res); return; }
    if (pathname === '/api/coupling') { await couplingRoute(req,res); return; }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404); res.end('Not found'); }
});
const port = Number(process.env.DOCQ_PORT || 4173);
server.listen(port, '127.0.0.1', () => console.log('Local: http://127.0.0.1:'+port));
