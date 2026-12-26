// Free daily prop articles. Exact picks only: player, side, line, stat. Nothing is inferred.
import { get, pool } from './http.js';
import { etDate } from './espn.js';
import { toLines, parsePick, norm } from './covers.js';

const site = (name, base, index, link, pick = null) => ({ name, base, index: [index].flat().map(p => base + p), link: new RegExp(`href="(?:${base.replaceAll('.', '\\.')})?(${link})"`, 'g'), pick });
// Free sites whose terms do not ban automated reading (checked Dec 25, 2026). Left out because theirs do: Action Network, Sportsbook Review, RotoWire,
// RotoGrinders, DraftKings Network, FanDuel, Sports Illustrated, Props Madness, CBS Sports, SportsLine, Dimers.
export const SITES = {
  wagertalk: site('WagerTalk', 'https://www.wagertalk.com', '/news/nba/', '/news/nba/best-nba-player-props[a-z0-9-]*/'),
  pickswise: site('Pickswise', 'https://www.pickswise.com', ['/nba/news/', '/nba/picks/'], '/nba/news/[a-z0-9-]*player-props[a-z0-9-]*/'),
  rotoballer: site('RotoBaller', 'https://www.rotoballer.com', '/category/nba', '/(?:best-nba-player-prop-bets|best-nba-prop-bets|nba-player-props)[a-z0-9-]*/\\d+'),
};
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
export const links = (html, s) => [...new Set([...html.matchAll(s.link)].map(m => s.base + m[1]))];
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
// The game date an address names, if it names one. "christmas-day" is December 25.
export function urlDate(url, year) {
  if (/christmas/.test(url)) return `${url.match(/-(20\d\d)\b/)?.[1] ?? year}-12-25`;
  let m = url.match(/-(\d{1,2})-(\d{1,2})-(\d\d)(?:\/\d*)?$/); if (m) return iso('20' + m[3], +m[1], +m[2]);
  m = [...url.matchAll(/-(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*-(\d{1,2})(?:-(20\d\d))?(?=-|\/|$)/g)].at(-1);
  return m ? iso(m[3] ?? year, MONTHS.indexOf(m[1]) + 1, +m[2]) : null;
}
// "Prop Bet: Karl-Anthony Towns (NYK) Over 18.5 Points in Spurs vs Knicks (-112)" becomes the pick and its price.
export function readLine(l) {
  if (l.length > 170) return null;
  const price = l.match(/\(\s*([+−-]\d{3,4})\b/)?.[1]?.replace('−', '-') ?? null;
  const t = l.replace(/^([^:]+?) (?:NBA |Player )*Prop (?:Pick|Bet):/i, (m, n) => /^best|christmas|today/i.test(n) ? m : n).replace(/^Steph Curry\b/, 'Stephen Curry').replace(/^.*?(?:bet|pick|prop|prediction|props)s?\b[^:]{0,60}: ?/i, '').replace(/\((?:[A-Z]{2,3})\)/g, '').replace(/\s*\([^)]*\)/g, '').replace(/\s+(?:NBA |Player )*Prop (?:Pick|Bet):?/i, '').replace(/:/g, '').replace(/\s+/g, ' ').trim();
  const m = t.match(/^([A-ZÀ-Ž][\p{L}.'’-]+(?: [\p{L}.'’-]+){1,3}?) (?:(over|under) (\d+(?:\.\d)?)|(\d+)\+) ((?:made |total )?[\p{L}\d+&,-]+(?: (?:[+&,]|and|made|assists?|rebounds?|points?|pointers?|threes?|3-pointers?|three-pointers?))*)(?: (?:in|at|vs\.?|against|for|tonight|-|–)\b.*)?$/iu);
  if (!m || /^play\b/i.test(m[1])) return null;
  const p = parsePick(m[2] ? `${m[1]} ${m[2]} ${m[3]} ${m[5]}` : `${m[1]} ${m[4]}+ ${m[5]}`);
  return !p || (p.cat === 'AST' && p.line > 14.5) ? null : { ...p, price: price ? +price : null }; // e.g. a "17.5 assists" typo for points
}
export function parseSite(html, url, source) {
  const seen = new Map(), published = html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1] ?? null;
  for (const l of toLines(html)) {
    const p = readLine(l); if (!p) continue;
    const k = [norm(p.player), p.cat].join(), was = seen.get(k);
    if (!was) seen.set(k, { ...p, kind: 'pick', source, who: source, url, published }); else was.price ??= p.price;
  }
  return [...seen.values()];
}
// An article counts for a date its address names, or else the day it came out.
const forDate = (url, html, date) => (urlDate(url, date.slice(0, 4)) ?? (html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1] ? etDate(html.match(/"datePublished"\s*:\s*"([^"]+)"/)[1]) : null)) === date;
export async function siteGuides(key, date) {
  const s = SITES[key], year = date.slice(0, 4), idx = await Promise.allSettled(s.index.map(u => get(u, { text: true, tries: 2 })));
  if (idx.every(x => x.reason)) throw idx[0].reason;
  const urls = [...new Set(idx.flatMap(x => x.value ? links(x.value, s) : []))].filter(u => [null, date].includes(urlDate(u, year))).slice(0, 12);
  const got = await pool(urls, 3, u => get(u, { text: true, tries: 2 }).then(h => forDate(u, h, date) ? parseSite(h, u, s.name) : []).catch(() => []));
  const m = new Map(); for (const x of got.flat()) { const k = [norm(x.player), x.cat].join(); if (!m.has(k)) m.set(k, x); }
  return [...m.values()];
}
