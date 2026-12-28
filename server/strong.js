// The Strong picks listed on Home, kept in their own record: ten a day, a few more only when they are really likely.
// The list follows the live lines until a game starts. Then that game's picks are frozen as last shown, and graded.
import { load, save } from './store.js';
import { settle } from './parlays.js';
export const HOME = { size: 10, extra: .62, most: 15 };
export async function trackStrong({ date, games, list, history, now = Date.now() }) {
  const of = new Map(games.map(g => [g.id, g])), begun = id => { const g = of.get(id); return g?.state !== 'pre' || Date.parse(g.start) <= now; };
  const all = (await load('strong', [])).filter(x => x.date !== date || begun(x.gameId)), frozen = all.filter(x => x.date === date), have = new Set(frozen.map(x => x.id));
  for (const { p, ev } of [...list].filter(x => !begun(x.p.gameId) && !have.has(x.p.id)).sort((a, b) => b.ev.chance - a.ev.chance)) {
    const n = all.filter(x => x.date === date).length; if (n >= HOME.most || (n >= HOME.size && ev.chance < HOME.extra)) break;
    const l = ev.lineup?.lift ? ev.lineup : { h: ev.h10, n: ev.n10 };
    all.push({ date, gameId: p.gameId, id: p.id, name: p.name, team: p.team, opp: p.opp.abbr, cat: ev.cat, side: ev.side, line: ev.line, price: ev.price, chance: ev.chance, h: l.h, n: l.n });
  }
  for (const x of all) settle(x, date, of, history);
  await save('strong', all);
  const g = all.filter(x => x.win != null), won = g.filter(x => x.win).length;
  return { won, lost: g.length - won, open: all.filter(x => x.win == null && !x.void).length, today: all.filter(x => x.date === date).map(x => ({ ...x, begun: begun(x.gameId) })).sort((a, b) => b.chance - a.chance), picks: all.filter(x => x.win != null || x.void).slice(-400).reverse() };
}
