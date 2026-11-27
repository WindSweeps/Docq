import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const python = process.env.WINDFREAK_PYTHON || fileURLToPath(new URL('../../ZZR的电学/windfreak-mcp/.venv/Scripts/python.exe', import.meta.url));
const bridge = fileURLToPath(new URL('./windfreak-client.py', import.meta.url));
const allowed = new Set(['list_serial_ports','read_status','read_input_power','set_frequency','set_power_level','set_power_range','set_output']);

export async function windfreakRoute(req, res) {
  const send = (status, value) => {
    res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(value));
  };
  if (req.method !== 'POST' || !['localhost:4173','127.0.0.1:4173'].includes(req.headers.host) ||
      req.headers.origin !== 'http://' + req.headers.host || req.headers['content-type'] !== 'application/json') {
    return send(403, {result:'请在本地工作台打开组件。'});
  }
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > 4096) return send(413,{result:'请求过长'});
  }
  let call;
  try { call = JSON.parse(body); } catch { return send(400,{result:'无效请求'}); }
  if (!allowed.has(call?.name) || !call.arguments || typeof call.arguments !== 'object') return send(400,{result:'未知插件操作'});
  const child = execFile(python, [bridge], {windowsHide:true,timeout:30000}, (error, stdout, stderr) => {
    if (error) return send(502, {result: error.code === 'ENOENT' ? '找不到插件环境，请配置 WINDFREAK_PYTHON。' : (stderr.trim().slice(-600) || error.message)});
    try {
      const reply = JSON.parse(stdout);
      send(reply.error ? 422 : 200, reply);
    } catch { send(502,{result:'插件返回了无效响应'}); }
  });
  child.stdin.on('error', () => {});
  child.stdin.end(JSON.stringify(call));
}
