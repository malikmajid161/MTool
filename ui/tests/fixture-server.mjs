// Test-only server. Serves the production build with unmodified contract examples.
// Never imported by the application or included in ui/dist.
import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const examples = resolve(root, '../contracts/examples');
const dist = resolve(root, 'dist');
const allowed = new Set((await readdir(examples)).filter(file => file.endsWith('.json')).map(file => file.slice(0, -5)));
allowed.add('empty');
const project = await fetch('http://127.0.0.1:4317/api/project').then(response => response.json());
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png' };

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1:5174');
    const requested = url.searchParams.get('fixture');
    const saved = /(?:^|; )fixture=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    const fixture = allowed.has(requested) ? requested : allowed.has(saved) ? saved : 'violation';
    if (requested && allowed.has(requested)) res.setHeader('Set-Cookie', `fixture=${fixture}; Path=/; SameSite=Strict`);
    res.setHeader('Cache-Control', 'no-store');
    const sendJson = body => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    if (url.pathname === '/api/project') return sendJson(project);
    if (url.pathname.endsWith('/events')) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': Static contract example\n\n'); return; }
    if (url.pathname.includes('/screenshots/')) {
      const base = JSON.parse(await readFile(resolve(examples, 'violation.json'), 'utf8'));
      if (!url.pathname.includes(`/${base.check_id}/`)) { res.writeHead(404); return res.end(); }
      const run = url.pathname.split('/').at(-1);
      if (!['working-1', 'working-2', 'failing'].includes(run)) { res.writeHead(404); return res.end(); }
      res.setHeader('Content-Type', 'image/png'); return res.end(await readFile(resolve(examples, `${run}.png`)));
    }
    if (url.pathname.startsWith('/api/checks')) {
      if (fixture === 'empty') return sendJson([]);
      const check = JSON.parse(await readFile(resolve(examples, `${fixture}.json`), 'utf8'));
      return sendJson(url.pathname === '/api/checks' ? [check] : check);
    }
    const file = url.pathname === '/' ? resolve(dist, 'index.html') : resolve(dist, `.${url.pathname}`);
    if (!file.startsWith(dist + sep)) { res.writeHead(404); return res.end(); }
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end(); }
}).listen(5174, '127.0.0.1', () => process.stdout.write('Contract fixture preview: http://127.0.0.1:5174/?fixture=violation\n'));
