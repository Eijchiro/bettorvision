// Outside guides: what other people's models and experts say about each prop. Recorded as published, never inferred.
import { get, pool } from './http.js';
import { norm, category, decode } from './covers.js';
import { SITES, siteGuides } from './sites.js';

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

let kept = { at: 0 };
export async function outsideGuides(date) {
  if (kept.date === date && Date.now() - kept.at < 30 * 6e4) return kept.value; // these pages change slowly, so ask at most twice an hour
  const keys = Object.keys(SITES), [covers, pros, ...sites] = await Promise.allSettled([
    (async () => {
      const league = await get(LEAGUE, { text: true, tries: 2 }), day = new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      const ids = [...new Set([...league.matchAll(/\/nba\/matchup\/(\d+)\/picks#props/g)].map(m => m[1]))].slice(0, 16);
      const pages = await pool(ids, 3, id => { const url = `${COVERS}/sport/basketball/nba/matchup/${id}/picks`; return get(url, { text: true, tries: 2 }).then(h => [h, url]).catch(() => null); });
      const ok = [[league, LEAGUE], ...pages.filter(Boolean)].filter(([h]) => h.includes(`, ${day} `) || h.includes(`${day},`)), m = new Map();
      for (const [h, u] of ok) for (const x of parseProjections(h, u)) { const k = [norm(x.player), x.cat].join(); if (!m.get(k)?.books.length) m.set(k, x); }
      return [...m.values()];
    })(),
    pool(Object.keys(PAGES), 2, k => get(`${BP}/${k}/`, { text: true, tries: 2 }).then(h => parseBettingPros(h, date, `${BP}/${k}/`).filter(x => x.cat === PAGES[k]), e => e))
      .then(l => { const ok = l.filter(Array.isArray); if (!ok.length) throw l[0]; return ok.flat(); }),
    ...keys.map(k => siteGuides(k, date)),
  ]);
  const got = { covers, bettingpros: pros, ...Object.fromEntries(keys.map((k, i) => [k, sites[i]])) };
  const value = { all: Object.values(got).flatMap(x => x.value ?? []), status: Object.fromEntries(Object.entries(got).map(([k, x]) => [k, x.reason ? `failed: ${x.reason.message}` : x.value.length])) };
  console.log('outside picks', JSON.stringify(value.status));
  kept = { date, at: covers.value && pros.value ? Date.now() : 0, value };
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
