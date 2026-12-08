// Serveur local pour tester : fichiers de public/ + API avec stockage sur disque et mails écrits dans test/.data/mails.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { makeApi } from '../lib/core.mjs';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const DATA = path.join(ROOT, 'test/.data');
const PORT = +(process.env.PORT || 8888);
const fk = k => path.join(DATA, 'store', k.replace(/\//g, '__'));
await fs.mkdir(path.join(DATA, 'store'), { recursive: true }); await fs.mkdir(path.join(DATA, 'mails'), { recursive: true });
const store = {
  getJSON: async k => { try { return JSON.parse(await fs.readFile(fk(k), 'utf8')); } catch { return null; } },
  setJSON: (k, v) => fs.writeFile(fk(k), JSON.stringify(v)),
  list: async p => (await fs.readdir(path.join(DATA, 'store'))).map(f => f.replace(/__/g, '/')).filter(k => k.startsWith(p)),
  del: k => fs.rm(fk(k), { force: true }),
  getBin: async k => { try { return await fs.readFile(fk(k)); } catch { return null; } },
  setBin: (k, b) => fs.writeFile(fk(k), b)
};
let n = 0;
const mailer = async m => { n++; await fs.writeFile(path.join(DATA, 'mails', `${Date.now()}-${n}.html`), `<!-- to: ${m.to} | subject: ${m.subject} -->\n` + m.html); };
const fixedNow = process.env.NOW ? () => new Date(process.env.NOW) : () => new Date();
const api = makeApi({ store, mailer, env: { ADMIN_PASSWORD: 'test1234', SITE_URL: `http://localhost:${PORT}` }, now: fixedNow });
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname.startsWith('/api/')) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const r = await api(new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  if (p === '/admin') p = '/admin.html'; if (p === '/devis') p = '/devis.html';
  try { const f = await fs.readFile(path.join(ROOT, 'public', p)); res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(f); }
  catch { res.writeHead(404); res.end('404'); }
}).listen(PORT, () => console.log('http://localhost:' + PORT));
