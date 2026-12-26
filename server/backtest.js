import { buildSeason, playerContext, regulars } from './context.js';
import { CATS, evaluate, passes, stat, decimal, implied, avg } from '../shared/engine.js';
import { ROW as R } from './espn.js';
const actual = r => ({ pts: r[R.pts], reb: r[R.reb], ast: r[R.ast], tpm: r[R.tpm] });
export const summarize = a => {
  const w = a.filter(x => x.win).length;
  return { n: a.length, wins: w, rate: a.length ? w / a.length : null, breakEven: a.length ? avg(a.map(x => implied(x.price))) : null, roi: a.length ? avg(a.map(x => (x.win ? decimal(x.price) - 1 : -1))) : null };
};
export async function runBacktest(h, lines, from = '2026-11-10') {
  const by = {}; for (const g of Object.values(h.games)) (by[g.date] ??= []).push(g);
  const days = Object.keys(by).filter(d => d >= from).sort(), strong = [], top = [], consider = [], all = [];
  for (const d of days) {
    const S = buildSeason(h, d);
    for (const g of by[d]) for (const [t, o, home] of [[g.home, g.away, 1], [g.away, g.home, 0]]) {
      const regs = regulars(S, t.id), box = g.teams[t.id], in_ = new Set(box.rows.map(r => r[R.id]));
      const outIds = new Set(regs.filter(r => !in_.has(r.id)).map(r => r.id));
      for (const r of box.rows) {
        const m = lines[g.id]?.[r[R.id]]; if (!m) continue;
        const p = playerContext(S, r[R.id], { gameId: g.id, teamId: t.id, oppId: o.id, oppAbbr: o.abbr, home, spread: g.spread, outIds, regs });
        if (!p) continue;
        let best = null, bestTier = null;
        for (const cat in m) {
          if (!CATS[cat]) continue; // steals and blocks are not rated
          const e = evaluate(p, cat, m[cat]); if (e.lean == null) continue;
          const v = stat(actual(r), cat); if (v === m[cat].line) continue;
          const x = { date: d, name: p.name, team: t.abbr, opp: o.abbr, cat, side: e.lean, line: m[cat].line, price: e.lean === 'over' ? m[cat].over : m[cat].under, result: v, win: e.lean === 'over' ? v > m[cat].line : v < m[cat].line, edge: e.edge };
          all.push(x);
          if (e.verdict === 'consider') consider.push(x);
          if (e.verdict === 'best' && (!bestTier || x.edge > bestTier.edge)) bestTier = x;
          if (passes(e.verdict) && (!best || x.edge > best.edge)) best = x;
        }
        if (best) strong.push(best);
        if (bestTier) top.push(bestTier);
      }
    }
  }
  return { from: days[0], to: days.at(-1), days: days.length, games: days.reduce((s, d) => s + by[d].length, 0),
    best: { ...summarize(top), days: new Set(top.map(x => x.date)).size, picks: top.map(({ edge, ...x }) => x).reverse() },
    strong: summarize(strong), consider: summarize(consider), all: summarize(all),
    weeks: weekly(strong), picks: strong.slice(-40).reverse().map(({ edge, ...x }) => x) };
}
function weekly(a) {
  const w = {};
  for (const x of a) { const t = new Date(x.date + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7); (w[t.toISOString().slice(0, 10)] ??= []).push(x); }
  return Object.entries(w).map(([week, x]) => ({ week, ...summarize(x) }));
}
