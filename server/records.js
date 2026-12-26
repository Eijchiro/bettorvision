// Did an outside pick land? Graded from box scores, at the line it was published with.
import { ROW as R } from './espn.js';
import { norm } from './covers.js';
import { load, save } from './store.js';
import { CATS, stance } from '../shared/engine.js';
export function gradePicks(picks, h) {
  const ids = new Map(); for (const [id, p] of Object.entries(h.players)) { const k = norm(p.name); ids.set(k, [...(ids.get(k) ?? []), id]); }
  const day = {}; for (const g of Object.values(h.games)) (day[g.date] ??= []).push(g);
  return picks.map(p => {
    const who = ids.get(norm(p.player)) ?? []; let row = null;
    for (const g of day[p.date] ?? []) for (const t of Object.values(g.teams)) row ??= t.rows.find(r => who.includes(String(r[R.id])));
    if (!row) return { ...p, result: null, win: null, void: true };
    const v = CATS[p.cat].parts.reduce((s, k) => s + row[R[k]], 0);
    return { ...p, result: v, win: v === p.line ? null : (v > p.line) === (p.side === 'over'), void: v === p.line };
  });
}

// Why a pick lost, from the box score against his previous 10 games. Facts only: what we were warned about, then minutes, tries and luck.
const TRY = { pts: ['fga', 'shots'], tpm: ['tpa', 'threes tried'] };
export function lossReview(x, h) {
  const rowIn = g => Object.values(g.teams).flatMap(t => t.rows).find(r => String(r[R.id]) === String(x.id)), g = h.games[x.gameId], r = g && rowIn(g); if (!r || x.result == null) return null;
  const old = Object.values(h.games).filter(k => k.date < x.date).sort((a, b) => b.start.localeCompare(a.start)).map(rowIn).filter(Boolean).slice(0, 10); if (old.length < 5) return null;
  const mean = k => old.reduce((s, y) => s + y[R[k]], 0) / old.length, n = v => String(Math.round(v * 10) / 10), under = x.side === 'under', off = Math.abs(x.result - x.line), out = [];
  if (x.warned?.length) out.push(`We had a warning: ${x.warned.join('; ')}.`);
  const dm = r[R.min] - mean('min'); if (Math.abs(dm) >= 4 && dm > 0 === under) out.push(`Played ${r[R.min]} minutes, usually ${n(mean('min'))}.`);
  for (const k of CATS[x.cat].parts) {
    const got = r[R[k]], usual = mean(k), name = { pts: 'points', reb: 'rebounds', ast: 'assists', tpm: 'threes' }[k]; if ((got > usual) !== under || Math.abs(got - usual) < Math.max(1, usual * .2)) continue;
    const t = TRY[k], tried = t && r[R[t[0]]], norm = t && mean(t[0]);
    out.push(`${got} ${got === 1 ? { rebounds: 'rebound', assists: 'assist', points: 'point', threes: 'three' }[name] : name}, usually ${n(usual)}${t ? Math.abs(tried - norm) >= Math.max(2, norm * .2) && tried > norm === under ? `, on ${tried} ${t[1]} instead of ${n(norm)}` : `, on a normal ${tried} ${t[1]}, so mostly ${under ? 'hot' : 'cold'} shooting` : ''}.`);
  }
  if (off <= 1) out.push('It missed by one.');
  return out.length ? out : ['Nothing unusual in his minutes or role. It just missed.'];
}

// Private record of every outside pick, saved before tip-off and graded later, so we can learn who is worth listening to. Never sent to the page.
export async function logOutside(date, players, games, history, start) {
  const log = await load('guide-log', []), have = new Set(log.map(x => x.k));
  if (date >= start) for (const p of players) {
    if (games.find(g => g.id === p.gameId)?.state !== 'pre') continue;
    for (const [cat, l] of Object.entries(p.guides)) for (const x of l) {
      const m = p.markets[cat], model = x.kind === 'model', key = x.source + (model ? ' model' : ''), k = [date, key, x.who, p.id, cat].join('|'); if (!CATS[cat] || have.has(k) || (model && !(m && x.books))) continue;
      const side = model ? (stance(x, 'over', m.line) === 1 ? 'over' : stance(x, 'under', m.line) === 1 ? 'under' : null) : x.side; if (!side) continue;
      log.push({ k, key, date, player: p.name, cat, side, line: model ? m.line : x.line, price: model ? m[side] ?? null : x.price ?? null, url: x.url }); have.add(k);
    }
  }
  const done = new Set(Object.values(history.games).map(g => g.date)), today = games.length && games.every(g => g.state === 'post');
  for (const x of log) if (x.win == null && !x.void && (x.date < date ? done.has(x.date) : today)) Object.assign(x, gradePicks([x], history)[0]);
  await save('guide-log', log);
}
