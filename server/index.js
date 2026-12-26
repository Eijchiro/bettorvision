import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { buildSlate } from './slate.js';
const PORT = process.env.PORT ?? 3000, EVERY = 10 * 60e3, root = new URL('../', import.meta.url);
const FILES = { '/': ['web/index.html', 'text/html'], '/styles.css': ['web/styles.css', 'text/css'], '/app.js': ['web/app.js', 'text/javascript'], '/art.js': ['web/art.js', 'text/javascript'],
  '/shared/engine.js': ['shared/engine.js', 'text/javascript'], ...Object.fromEntries(['chakra-600', 'chakra-700i', 'jakarta', 'jetbrains'].map(f => [`/${f}.woff2`, [`web/${f}.woff2`, 'font/woff2']])), '/favicon.svg': ['web/favicon.svg', 'image/svg+xml'] };
let slate = null, body = null, error = null, building = null;
export function refresh() {
  return building ??= buildSlate().then(s => { slate = s; body = gzipSync(JSON.stringify(s)); error = null; console.log(new Date().toISOString(), 'slate', s.date, s.games.length, 'games,', s.picks.top.length, 'best bets,', s.picks.strong.length, 'strong'); })
    .catch(e => { error = e.message; console.error('refresh failed:', e.message); }).finally(() => { building = null; });
}
http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const send = (code, type, data, extra = {}) => { res.writeHead(code, { 'content-type': type + (/text|json|svg/.test(type) ? '; charset=utf-8' : ''), 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache', ...extra }); res.end(req.method === 'HEAD' ? undefined : data); };
  if (!['GET', 'HEAD'].includes(req.method)) return send(405, 'text/plain', 'Method not allowed');
  if (path === '/slate.json') {
    if (!body) await refresh();
    return body ? send(200, 'application/json', body, { 'content-encoding': 'gzip' }) : send(503, 'application/json', JSON.stringify({ error: 'The data sources could not be reached. Try again shortly.' }));
  }
  if (path === '/health') return send(slate ? 200 : 503, 'application/json', JSON.stringify({ date: slate?.date ?? null, builtAt: slate?.builtAt ?? null, error }));
  const f = FILES[path]; if (!f) return send(404, 'text/plain', 'Not found');
  try { send(200, f[1], await readFile(new URL(f[0], root))); } catch { send(404, 'text/plain', 'Not found'); }
}).listen(PORT, () => { console.log(`BettorVision on http://localhost:${PORT}`); refresh(); setInterval(refresh, EVERY); });
