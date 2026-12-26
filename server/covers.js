// Public picks from Covers' daily articles. Only what the article states is recorded; nothing is inferred.
import { get } from './http.js';
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const ENT = { amp: '&', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', eacute: 'é', ccaron: 'č', cacute: 'ć' };
export const decode = s => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);
export const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '').replace(/[^a-z]/g, '');

export function toLines(html) {
  return decode(html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, '').replace(/<(br|\/p|\/h\d|\/li|\/tr|\/div)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
export function category(s) {
  s = s.toLowerCase();
  const p = /\bpoints?\b|\bpts\b/.test(s), r = /\brebounds?\b|\breb\b/.test(s), a = /\bassists?\b|\bast\b/.test(s);
  if (/\bpra\b/.test(s) || (p && r && a)) return 'PRA';
  if (/quarter|half|double|steal|block|first/.test(s)) return null;
  if (/3-pointers?|three-pointers?|threes|\b3pm\b|made 3s|triples/.test(s)) return '3PM';
  return p && a ? 'PA' : p && r ? 'PR' : r && a ? 'RA' : p ? 'PTS' : r ? 'REB' : a ? 'AST' : null;
}
export function parsePick(t) {
  let m = t.match(/^(.+?) (over|under) (\d+(?:\.5)?) (.+?)(?: \(|$)/i);
  if (m) { const cat = category(m[4]); return cat && { player: m[1].trim(), side: m[2].toLowerCase(), line: +m[3], cat }; }
  m = t.match(/^(.+?) (\d+)\+ (.+?)(?: \((yes|no)\))?(?: \(|$)/i);
  if (m) { const cat = category(m[3]); return cat && { player: m[1].trim(), side: /no/i.test(m[4] ?? '') ? 'under' : 'over', line: +m[2] - .5, cat }; }
  return null;
}
export function parseArticle(html, url) {
  const published = html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1] ?? null, lines = toLines(html), out = [];
  lines.forEach((l, i) => {
    const m = l.match(/^(?:🎯 ?)?(?:Prop|Best bet|Pick|My best bet|Prediction): ?(.+)$/iu); if (!m) return;
    const pick = parsePick(m[1]); if (!pick) return;
    const who = lines.slice(Math.max(0, i - 5), i).reverse().find(x => /Analyst:/.test(x))?.match(/Analyst: ?([^(]+?) ?(?:\(([^)]+)\))?$/);
    const why = lines.slice(i + 1, i + 4).find(x => x.length > 60) ?? '';
    out.push({ ...pick, source: 'Covers', kind: 'Betting publication', analyst: who?.[1] ?? null, analystRecord: who?.[2] ?? null, url, published,
      excerpt: why.length > 170 ? why.slice(0, 167).replace(/\s\S*$/, '') + '…' : why });
  });
  return out;
}
export function articleLinks(html, tail) {
  const re = new RegExp(`href="(?:https://www\\.covers\\.com)?(/nba/(?:player-props|top-picks)(?:-[a-z]+)?-${tail})"`, 'g');
  return [...new Set([...html.matchAll(re)].map(m => 'https://www.covers.com' + m[1]))];
}
export async function coversPicks(date) {
  const [y, m, d] = date.split('-').map(Number), tail = `${MON[m - 1]}-${d}-${y}`, picks = [], seen = new Set();
  let found = 0, error = null, urls = [];
  // Article addresses vary from day to day, so they are read from Covers' NBA page.
  try { urls = articleLinks(await get('https://www.covers.com/nba', { text: true, tries: 2 }), tail); } catch (e) { error = e.message; }
  for (const url of urls) {
    try {
      const html = await get(url, { text: true, tries: 2 }); found++;
      for (const p of parseArticle(html, url)) {
        const k = [norm(p.player), p.cat, p.side].join('|');   // the same pick repeated across Covers pages counts once
        if (!seen.has(k)) { seen.add(k); picks.push(p); }
      }
    } catch (e) { if (e.status !== 404) error = e.message; }
  }
  return { picks, status: found ? 'ok' : error ? 'unavailable' : 'not-published', error };
}

// A writer whose own published props record is losing over 40 or more picks doesn't get a vote. "57-61, -10.81 units"
export function losing(record) { const m = record?.match(/(\d+)-(\d+)/); return !!m && +m[1] + +m[2] >= 40 && +m[1] <= +m[2]; }
