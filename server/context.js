// Turns raw box scores into the context the engine reads. Everything here uses only games before `date`.
import { ROW as R } from './espn.js';
import { readFileSync } from 'node:fs';
import { avg } from '../shared/engine.js';
const group = pos => (/G/.test(pos) ? 'G' : /C/.test(pos) ? 'C' : 'F');
const VERSUS = JSON.parse(readFileSync(new URL('./versus.json', import.meta.url), 'utf8')).players;
const NAMES = { G: 'guards', F: 'forwards', C: 'centers' };
const KEYS = ['pts', 'reb', 'ast', 'tpm'];

// A bigger role: shots and minutes clearly up over the last five games while rotation teammates are out, including long absences.
// Shown on the page only. In the replay it did not predict overs (159 of 350 when it was the only reason), so it never changes a rating.
export function biggerRole(S, pid, teamId, outIds) {
  const g = S.logs[pid] ?? [], a = g.slice(0, 5), b = g.slice(5); if (b.length < 5) return null;
  const shots = l => avg(l.map(x => x.fga)), min = l => avg(l.map(x => x.min));
  if (shots(a) - shots(b) < Math.max(2, .2 * shots(b)) || min(a) - min(b) < 2) return null;
  const out = [...outIds].filter(i => i !== pid && S.lastTeam[i] === teamId).map(i => ({ name: S.players[i]?.name, l: S.logs[i].filter(x => x.team === teamId) })).filter(x => x.name && x.l.length >= 3 && min(x.l) >= 24).sort((x, y) => avg(y.l.map(v => v.pts)) - avg(x.l.map(v => v.pts))).map(x => x.name);
  return out.length ? { out, shots: [shots(b), shots(a)], min: [min(b), min(a)] } : null;
}

// Who takes the shots when one of the team's top three shooters is newly out: this player's numbers with and without that teammate.
// Shown on the page only. Over the 80 games this season where a player became the top option, points overs hit 34 times, so it never changes a rating.
export function topOption(S, pid, teamId, outIds, regs) {
  const of = i => (S.logs[i] ?? []).filter(x => x.team === teamId), shot = l => avg(l.map(x => x.fga + .44 * x.fta));
  const order = regs.map(r => ({ id: r.id, name: r.name, shots: shot(of(r.id).slice(0, 15)) })).sort((a, b) => b.shots - a.shots);
  const left = order.filter(r => !outIds.has(r.id)), rank = left.findIndex(r => r.id === pid) + 1; if (!rank || rank > 3) return null;
  const mine = of(pid), sum = l => ({ n: l.length, shots: shot(l), min: avg(l.map(x => x.min)), ...Object.fromEntries(KEYS.map(k => [k, avg(l.map(x => x[k]))])) });
  for (const star of order.slice(0, 3)) {
    if (star.id === pid || !outIds.has(star.id)) continue;
    const played = new Set(of(star.id).map(x => x.id)), w = mine.filter(x => played.has(x.id)), wo = mine.filter(x => !played.has(x.id));
    if (w.length < 3 || wo.length < 3 || !mine.slice(0, 10).some(x => played.has(x.id)) || shot(wo) - shot(w) < 2) continue; // long absences are already in the recent numbers
    return { star: star.name, top: rank === 1 && star.shots > left[0].shots, with: sum(w), without: sum(wo), ids: wo.map(x => x.id) };
  }
  return null;
}

export function buildSeason(history, date) {
  const games = Object.values(history.games).filter(g => g.date < date).sort((a, b) => b.start.localeCompare(a.start));
  const teams = {}, logs = {}, lastTeam = {};
  const T = id => (teams[id] ??= { games: [], allow: { G: { pts: 0, reb: 0, ast: 0, tpm: 0 }, F: { pts: 0, reb: 0, ast: 0, tpm: 0 }, C: { pts: 0, reb: 0, ast: 0, tpm: 0 } }, pace: [] });
  for (const g of games) {
    const poss = {};
    for (const id in g.teams) poss[id] = g.teams[id].rows.reduce((s, r) => s + r[R.fga] + .44 * r[R.fta] - r[R.oreb] + r[R.to], 0);
    const pace = avg(Object.values(poss));
    for (const [id, opp, home] of [[g.home.id, g.away, 1], [g.away.id, g.home, 0]]) {
      const box = g.teams[id], t = T(id), o = T(opp.id), me = home ? g.home : g.away;
      t.games.push({ id: g.id, date: g.date, won: me.score > opp.score, pa: opp.score, pace, min: Object.fromEntries(box.rows.map(r => [r[R.id], r[R.min]])) });
      t.pace.push(pace);
      for (const r of box.rows) {
        const pid = r[R.id], a = o.allow[group(history.players[pid]?.pos ?? '')];
        a.pts += r[R.pts]; a.reb += r[R.reb]; a.ast += r[R.ast]; a.tpm += r[R.tpm];
        lastTeam[pid] ??= id;
        (logs[pid] ??= []).push({ id: g.id, date: g.date, opp: opp.abbr, home, team: id, st: r[R.st], min: r[R.min], pts: r[R.pts], reb: r[R.reb], ast: r[R.ast], tpm: r[R.tpm], tpa: r[R.tpa], fga: r[R.fga], fta: r[R.fta], stl: r[R.stl], blk: r[R.blk], margin: me.score - opp.score });
      }
    }
  }
  const ids = Object.keys(teams), league = { pace: avg(ids.flatMap(i => teams[i].pace)) || 1 };
  for (const G of ['G', 'F', 'C']) league[G] = Object.fromEntries(KEYS.map(k => [k, avg(ids.map(i => teams[i].allow[G][k] / teams[i].games.length)) || 1]));
  // Points allowed per 100 possessions, and where that ranks (1 is the best defense).
  for (const i of ids) { const t = teams[i]; t.drtg = ['G', 'F', 'C'].reduce((s, G) => s + t.allow[G].pts, 0) / t.games.length / avg(t.pace) * 100; }
  [...ids].sort((a, b) => teams[a].drtg - teams[b].drtg).forEach((i, k) => { teams[i].drank = k + 1; });
  // Current form: record, streak and points allowed per 100 possessions over the last 10 games.
  for (const i of ids) { const l = teams[i].games.slice(0, 10), k = l.findIndex(g => g.won !== l[0].won); teams[i].form = { n: l.length, w: l.filter(g => g.won).length, streak: (k < 0 ? l.length : k) * (l[0].won ? 1 : -1), drtg: l.reduce((s, g) => s + g.pa, 0) / l.reduce((s, g) => s + g.pace, 0) * 100 }; }
  [...ids].sort((a, b) => teams[a].form.drtg - teams[b].form.drtg).forEach((i, k) => { teams[i].form.rank = k + 1; });
  return { teams, logs, league, lastTeam, players: history.players };
}

export function opponent(S, id, abbr, pos) {
  const t = S.teams[id], G = group(pos);
  if (!t) return { id, abbr, allow: {}, pace: 1, games: 0 };
  return { id, abbr, pace: avg(t.pace) / S.league.pace, paceRaw: avg(t.pace), games: t.games.length, drtg: t.drtg, drank: t.drank, form: t.form, of: Object.keys(S.teams).length,
    allow: Object.fromEntries(KEYS.map(k => [k, t.allow[G][k] / t.games.length / S.league[G][k]])),
    allowRaw: Object.fromEntries(KEYS.map(k => [k, t.allow[G][k] / t.games.length])) };
}

// This player's games for the team that a teammate missed.
export function gamesWithout(S, pid, teamId, mateId) {
  const played = new Set((S.teams[teamId]?.games ?? []).filter(g => mateId in g.min).map(g => g.id));
  return (S.logs[pid] ?? []).filter(g => g.team === teamId && !played.has(g.id)).map(g => g.id);
}

// Regulars: at least 24 minutes a game across recent appearances for this team.
export function regulars(S, teamId) {
  return Object.keys(S.logs).filter(pid => S.lastTeam[pid] === teamId).map(pid => {
    const l = S.logs[pid].filter(g => g.team === teamId).slice(0, 10);
    return { id: pid, name: S.players[pid]?.name ?? '', min: avg(l.map(g => g.min)), n: l.length };
  }).filter(x => x.n >= 5 && x.min >= 24);
}

// outIds: players ruled out for this game.
export function playerContext(S, pid, { gameId, teamId, oppId, oppAbbr, home, spread, outIds, regs, injury = null }) {
  const info = S.players[pid]; if (!info) return null;
  const games = S.logs[pid] ?? [], tg = S.teams[teamId]?.games ?? [];
  const mine = games.filter(g => g.team === teamId);
  const recent = tg.slice(0, 5).filter(g => !(pid in g.min)).length;
  const newAbsence = [], absences = [];
  let boost = null;
  for (const r of regs) {
    if (r.id === pid || !outIds.has(r.id)) continue;
    const played = new Set(tg.filter(g => r.id in g.min).map(g => g.id));
    const wo = mine.filter(g => !played.has(g.id)), w = mine.filter(g => played.has(g.id));
    const d = k => avg(wo.map(g => g[k])) - avg(w.map(g => g[k]));
    const split = wo.length >= 3 && w.length >= 3 ? { games: wo.length, min: d('min'), pts: d('pts'), reb: d('reb'), ast: d('ast'), tpm: d('tpm') } : null;
    const last = mine.slice(0, 10), without = last.filter(g => !played.has(g.id)).length; // are the recent numbers mostly from games with this teammate?
    absences.push({ id: r.id, name: r.name, split, games: wo.length, ids: last.filter(g => !played.has(g.id)).map(g => g.id) });
    if (last.length && without < last.length / 2) { newAbsence.push({ id: r.id, name: r.name, wo: wo.map(g => g.id) }); if (split && Math.abs(split.min) > Math.abs(boost?.min ?? 0)) boost = split; }
  }
  // Regular teammates who missed at least two of this player's games, for the with/without filter.
  const mates = regs.filter(r => r.id !== pid).map(r => ({ name: r.name, out: mine.filter(g => { const t = tg.find(x => x.id === g.id); return t && !(r.id in t.min); }).map(g => g.id) })).filter(r => r.out.length >= 2).slice(0, 4);
  // Games played with tonight's lineup: every regular teammate whose availability has varied has the same status as tonight (the two biggest, 28+ minutes a game).
  const varied = regs.filter(r => r.id !== pid && r.min >= 28).map(r => ({ ...r, out: outIds.has(r.id), was: new Map(mine.map(g => [g.id, !(r.id in (tg.find(x => x.id === g.id)?.min ?? {}))])) }))
    .filter(r => { const n = [...r.was.values()].filter(Boolean).length; return n >= 2 && mine.length - n >= 2; }).sort((a, b) => b.out - a.out || b.min - a.min).slice(0, 2);
  const lineup = varied.length ? { ids: mine.filter(g => varied.every(r => r.was.get(g.id) === r.out)).slice(0, 10).map(g => g.id), out: varied.filter(r => r.out).map(r => r.name), in: varied.filter(r => !r.out).map(r => r.name) } : null;
  const w = VERSUS[pid]?.[oppId], versus = w ? { n: w[0], z: w.slice(1, 5), total: w.slice(5, 9), usual: w.slice(9, 13) } : null;
  return { id: pid, role: biggerRole(S, pid, teamId, outIds), option: topOption(S, pid, teamId, outIds, regs), lineup, mates, versus, name: info.name, pos: info.pos, num: info.num, posName: NAMES[group(info.pos)], gameId, teamId, home, spread,
    opp: opponent(S, oppId, oppAbbr, info.pos), games, injury, returning: mine.length > 0 && recent >= 2 && pid in (tg[0]?.min ?? {}), newAbsence, absences, boost };
}
