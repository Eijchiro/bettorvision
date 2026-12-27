// Suggested parlays: chosen by chance to hit, kept at their lines from the big check on, and graded for the history.
import { stat, grade, assess } from '../shared/engine.js';
import { load, save } from './store.js';

// Fills in one pick's result from the final box score. Did not play, postponed or landed exactly on the line = void.
export function settle(x, date, of, history) {
  if (x.win != null || x.void) return x;
  if (x.date === date && /postpon|cancel/i.test(of.get(x.gameId)?.status ?? '')) { x.void = true; return x; }
  const g = history.games[x.gameId]; if (!g) return x;
  const r = Object.values(g.teams).flatMap(b => b.rows).find(r => r[0] === x.id); if (!r) { x.void = true; return x; }
  x.result = stat({ pts: r[3], reb: r[4], ast: r[5], tpm: r[6] }, x.cat);
  const how = grade(x.result, x.line, x.side); if (how === 'push') x.void = true; else x.win = how === 'hit';
  return x;
}

export const SLOTS = { 2: 3, 3: 2 };
const lean = x => x.ev.verdict === 'consider';
// Every double or triple from different games, likeliest first. At most one Lean, and any parlay with a Lean ranks below those without.
export function combos(k, pool, used = new Set()) {
  const out = [], taken = new Set(used);
  const rec = (start, pick) => {
    if (pick.length === k) {
      const leans = pick.filter(lean).length; if (leans > 1 || assess(pick).verdict === 'not') return;
      if (new Set(pick.map(x => x.p.gameId)).size < k) return;
      out.push({ pick, leans, score: pick.reduce((s, x) => s * ((x.ev.chance ?? .5) + (x.ev.verdict === 'best' ? .02 : 0)), 1) }); return;
    }
    for (let i = start; i < pool.length; i++) rec(i + 1, [...pick, pool[i]]);
  };
  rec(0, []);
  return out.sort((x, y) => x.leans - y.leans || y.score - x.score).filter(c => { if (c.pick.some(x => taken.has(x.p.id))) return false; c.pick.forEach(x => taken.add(x.p.id)); return true; });
}

const toLeg = ({ p, ev }) => ({ id: p.id, name: p.name, team: p.team, opp: p.opp.abbr, home: p.home, gameId: p.gameId, cat: ev.cat, side: ev.side, line: ev.line, price: ev.price ?? null, tier: ev.verdict, chance: ev.chance ?? null });
const sure = l => l.tier === 'best' || l.tier === 'strong';
// Every game day gets at least one. If nothing passes the normal rules, take the likeliest double left, from different games when there is more than one, and mark it as riskier.
export function fallback(pool) {
  const l = [...pool].sort((a, b) => (b.ev.chance ?? 0) - (a.ev.chance ?? 0)).slice(0, 40), all = l.flatMap((a, i) => l.slice(i + 1).filter(b => b.p.id !== a.p.id).map(b => ({ pick: [a, b], apart: a.p.gameId !== b.p.gameId, score: (a.ev.chance ?? 0) * (b.ev.chance ?? 0) }))).filter(c => assess(c.pick.map(x => ({ ...x, ev: { ...x.ev, verdict: 'strong' } }))).verdict !== 'not');
  return all.sort((x, y) => y.apart - x.apart || y.score - x.score)[0]?.pick ?? null;
}
// One missed leg loses it. A void leg drops out, as sportsbooks do, and the rest decide.
export function gradeParlay(x) {
  const live = x.legs.filter(l => !l.void);
  if (live.some(l => l.win === false)) x.win = false;
  else if (x.legs.every(l => l.win != null || l.void)) { if (live.length) x.win = true; else x.void = true; }
  return x;
}
export async function trackParlays({ date, games, pool, spare = [], history, hurt = new Map(), open, now = Date.now() }) {
  const all = await load('parlays', []), of = new Map(games.map(g => [g.id, g])), begun = id => { const g = of.get(id); return g?.state !== 'pre' || Date.parse(g.start) <= now; };
  let mine = all.filter(x => x.date === date), early = [];
  for (const x of mine) if (!x.pulled && !x.legs.some(l => begun(l.gameId)) && x.legs.some(l => hurt.has(l.id))) x.pulled = x.legs.filter(l => hurt.has(l.id)).map(l => l.name).join(', ');
  for (const k of [2, 3]) {
    const live = mine.filter(x => x.legs.length === k && !x.pulled), solid = live.filter(x => x.legs.every(sure)).length;
    // A parlay with a Lean never blocks a stronger one that shows up later in the day.
    let full = SLOTS[k] - live.length, strong = SLOTS[k] - solid;
    for (const c of combos(k, pool, new Set(live.flatMap(x => x.legs.map(l => l.id))))) {
      if (!(c.leans ? full > 0 : strong > 0)) continue;
      full--; if (!c.leans) strong--;
      (now >= open ? mine : early).push({ date, legs: c.pick.map(toLeg), savedAt: new Date(now).toISOString() });
    }
  }
  if (!early.length && !mine.some(x => !x.pulled)) { const f = fallback(spare.filter(x => !x.p.questionable?.length)) ?? fallback(spare); // a teammate in doubt is a last resort, an injured player never is
    if (f) (now >= open ? mine : early).push({ date, legs: f.map(toLeg), risky: true, savedAt: new Date(now).toISOString() }); }
  const keep = [...all.filter(x => x.date !== date), ...mine];
  for (const x of keep) if (!x.pulled && x.win == null && !x.void) { for (const l of x.legs) settle(Object.assign(l, { date: x.date }), date, of, history); for (const l of x.legs) delete l.date; gradeParlay(x); }
  await save('parlays', keep);
  const counted = keep.filter(x => !x.pulled), sum = k => { const l = counted.filter(x => x.legs.length === k); return { won: l.filter(x => x.win).length, lost: l.filter(x => x.win === false).length, open: l.filter(x => x.win == null && !x.void).length }; };
  return { today: [...mine.filter(x => !x.pulled), ...early], doubles: sum(2), triples: sum(3), past: counted.filter(x => x.win != null || x.void).slice(-100).reverse() };
}
