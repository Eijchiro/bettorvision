// Outside guides: what other people's models and experts say about each prop. Recorded as published, never inferred.
import { get, pool } from './http.js';
import { norm, category, decode } from './covers.js';
import { SITES, siteGuides } from './sites.js';
import { load, save } from './store.js';

const COVERS = 'https://www.covers.com', LEAGUE = `${COVERS}/sport/basketball/nba/player-props`, BP = 'https://www.bettingpros.com/nba/picks/prop-bets';
const BOOK = { draft: 'DraftKings', fanduel: 'FanDuel', betmgm: 'BetMGM', bet365: 'bet365', betrivers: 'BetRivers', thescore: 'theScore Bet', caesars: 'Caesars', betfanatics: 'Fanatics', hard: 'Hard Rock' };
const strip = s => decode(s.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// Covers' projection cards: its own model's number, its star rating, and the line at each sportsbook.
export function parseProjections(html, url) {
  return html.split(/<section class="picks-card game-projections-container/).slice(1).flatMap(c => {
    const slug = c.match(/\/nba\/players\/\d+\/([a-z0-9-]+)/)?.[1], call = c.match(/class="prediction[^>]*>\s*([ou])(\d+(?:\.5)?) ([^<]+)</), proj = c.match(/>\s*(\d+(?:\.\d+)?) (?:OVER|UNDER)\s*</);
    const cat = call && category(call[3]); if (!slug || !cat || !proj) return [];
    const table = c.slice(c.indexOf('compare-odds-content')), seen = new Set(), books = [];
    if (c.includes('compare-odds-content')) for (const m of table.matchAll(/slug=(\w+)[\s\S]*?<b[^>]*>\s*[ou](\d+(?:\.5)?)\s*<\/b>\s*(?:&nbsp;)?\s*([+-]?\d+)/g)) if (!seen.has(m[1])) { seen.add(m[1]); books.push({ book: BOOK[m[1]] ?? m[1], line: +m[2], price: +m[3] }); }
    return [{ player: slug.replace(/-/g, ' '), cat, kind: 'model', source: 'Covers', who: 'Covers projection', side: call[1] === 'o' ? 'over' : 'under', line: +call[2], proj: +proj[1], stars: +(c.match(/Star rating: (\d)/)?.[1] ?? 0) || null, books, url }];
  });
}

// BettingPros: only the projection and over/under its page shows every visitor. Its locked columns (win chance, rating, hit rates) are not read.
const PAGES = { points: 'PTS', rebounds: 'REB', assists: 'AST', threes: '3PM', 'points-assists': 'PA', 'points-rebounds': 'PR', 'rebounds-assists': 'RA', 'points-assists-rebounds': 'PRA' };
const MARKET = { 156: 'PTS', 157: 'REB', 151: 'AST', 162: '3PM', 335: 'PA', 336: 'PR', 337: 'RA', 338: 'PRA' };
export function parseBettingPros(html, date, url) {
  const isle = [...html.matchAll(/<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)].flatMap(m => { try { return [JSON.parse(m[1])]; } catch { return []; } }).find(o => o?.date && JSON.stringify(o).includes('"participant"'));
  if (!isle) throw new Error('page layout changed'); if (isle.date !== date) return [];
  const rows = []; (function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (o.participant && o.projection) rows.push(o); else Object.values(o).forEach(walk); } })(isle);
  return rows.flatMap(x => {
    const cat = MARKET[x.market_id], side = x.projection.recommended_side, line = x[side]?.line;
    return cat && line != null && Number.isFinite(x.projection.value) ? [{ player: x.participant.name, cat, kind: 'model', source: 'BettingPros', who: 'BettingPros projection', side, line, proj: x.projection.value, books: [], url }] : [];
  });
}

// These pages rotate which players they list and sometimes fail to load. A projection published today counts for three hours after it was last seen, and a newer one always replaces it.
export function remember(pages, url, date, rows, now = Date.now()) {
  const was = pages[url]?.date === date ? pages[url].rows : [], key = x => norm(x.player) + x.cat, fresh = new Set((rows ?? []).map(key));
  const old = was.filter(x => !fresh.has(key(x)) && now - x.seen < 3 * 36e5), all = [...(rows ?? []).map(x => ({ ...x, seen: now })), ...old];
  if (all.length) pages[url] = { date, rows: all }; else delete pages[url];
  return { rows: all, old: old.length > 0 };
}

let kept = { at: 0 };
export async function outsideGuides(date) {
  if (kept.date === date && Date.now() - kept.at < 30 * 6e4) return kept.value; // these pages change slowly, so ask at most twice an hour
  const pages = await load('guide-pages', {}), failed = [], reused = []; let missing = 0;
  const read = async (url, parse) => {
    let rows = null; try { rows = parse(await get(url, { text: true, tries: 4 })); } catch (e) { failed.push(`${url.split('/').slice(-3).join('/')}: ${e.message}`); }
    const got = remember(pages, url, date, rows); if (got.old) reused.push(url); if (rows === null && !got.old) { missing++; return null; } return got.rows;
  };
  const keys = Object.keys(SITES), [covers, pros, ...sites] = await Promise.allSettled([
    (async () => {
      const day = new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }), at = id => `${COVERS}/sport/basketball/nba/matchup/${id}/picks`;
      let ids = []; const cards = (h, u) => (h.includes(`, ${day} `) || h.includes(`${day},`) ? parseProjections(h, u) : []);
      const league = await read(LEAGUE, h => { ids = [...new Set([...h.matchAll(/\/nba\/matchup\/(\d+)\/picks#props/g)].map(m => m[1]))].slice(0, 16); return cards(h, LEAGUE); });
      const urls = new Set([...ids.map(at), ...Object.keys(pages).filter(u => u.includes('/matchup/') && pages[u].date === date)]);
      const rest = await pool([...urls], 2, u => read(u, h => cards(h, u))), all = [league, ...rest]; if (all.every(x => x === null)) throw new Error(failed[0] ?? 'no pages');
      const m = new Map(); for (const x of all.flatMap(l => l ?? [])) { const k = [norm(x.player), x.cat].join(); if (!m.get(k)?.books.length) m.set(k, x); }
      return [...m.values()];
    })(),
    pool(Object.keys(PAGES), 2, k => read(`${BP}/${k}/`, h => parseBettingPros(h, date, `${BP}/${k}/`).filter(x => x.cat === PAGES[k])))
      .then(l => { if (l.every(x => x === null)) throw new Error(failed.at(-1) ?? 'no pages'); return l.flatMap(x => x ?? []); }),
    ...keys.map(k => siteGuides(k, date)),
  ]);
  const got = { covers, bettingpros: pros, ...Object.fromEntries(keys.map((k, i) => [k, sites[i]])) };
  const value = { all: Object.values(got).flatMap(x => x.value ?? []), status: Object.fromEntries(Object.entries(got).map(([k, x]) => [k, x.reason ? `failed: ${x.reason.message}` : x.value.length])) };
  for (const u of Object.keys(pages)) if (pages[u].date !== date) delete pages[u];
  await save('guide-pages', pages); value.status.missing = missing;
  console.log('outside picks', JSON.stringify(value.status), 'reused', reused.length, failed.length ? `failed pages: ${failed.join(' | ')}` : '');
  kept = { date, at: covers.value && pros.value && !missing ? Date.now() : 0, value };
  return value;
}

// Attach guides to a player by full name.
export function guidesFor(p, all) {
  const mine = all.filter(x => norm(x.player) === norm(p.name));
  const by = {}; for (const x of mine) (by[x.cat] ??= []).push(x);
  // Combo props: Covers projects each stat on its own, so its numbers are added together and labelled that way.
  for (const [cat, of] of Object.entries({ PA: ['PTS', 'AST'], PR: ['PTS', 'REB'], RA: ['REB', 'AST'], PRA: ['PTS', 'REB', 'AST'] })) {
    const m = of.map(c => by[c]?.find(x => x.kind === 'model' && x.source === 'Covers')); if (m.includes(undefined) || by[cat]?.some(x => x.kind === 'model' && x.source === 'Covers')) continue;
    (by[cat] ??= []).push({ cat, kind: 'model', source: 'Covers', who: 'Covers projections, added up', proj: m.reduce((s, x) => s + x.proj, 0), url: m[0].url });
  }
  return by;
}
