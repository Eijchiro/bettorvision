// Assembles everything the site shows for one NBA date.
import { scoreboard, injuries, propLines, rosterBios, currentSlate, addDays } from './espn.js';
import { coversPicks, norm, losing } from './covers.js';
import { outsideGuides, guidesFor } from './guides.js';
import { logOutside, lossReview } from './records.js';
import { buildSeason, playerContext, regulars } from './context.js';
import { updateHistory } from './history.js';
import { load, save } from './store.js';
import { pool } from './http.js';
import { onePer, CATS, evaluate, assess, stat, avg, grade } from '../shared/engine.js';

// Outside picks shape the ratings, but the page only ever gets numbers, never where they came from.
const anonymous = by => { const ids = new Map(), id = s => ids.get(s) ?? (ids.set(s, ids.size + 1), ids.size); return Object.fromEntries(Object.entries(by).map(([c, l]) => [c, l.map(x => ({ source: id(x.source), kind: x.kind, side: x.side, line: x.line, ...(x.proj != null && { proj: x.proj }), ...(x.books?.length && { books: x.books }) }))])); };
export const packGame = g => [g.id, g.date, g.opp, g.home, g.st, g.min, g.pts, g.reb, g.ast, g.tpm, g.tpa, g.fga, g.fta, g.margin, g.stl, g.blk, g.team];
const attempt = async (name, sources, fn, fallback) => {
  try { const v = await fn(); sources.push({ name, status: 'ok', at: new Date().toISOString() }); return v; }
  catch (e) { sources.push({ name, status: 'unavailable', note: e.message, at: new Date().toISOString() }); return fallback; }
};

// The record starts on the day this site went live. Nothing before it is counted.
export const START = '2026-12-24';
// On a day without games, show the next day that has them.
async function gameDay(today) {
  const first = await scoreboard(today); if (first.length) return [today, first];
  for (let n = 1; n <= 7; n++) { const d = addDays(today, n), g = await scoreboard(d).catch(() => []); if (g.length) return [d, g]; }
  return [today, first];
}

// The day's big check: 3 hours before the first game (5 minutes of slack for the timer). Best Bets are only an early look until then; from then on they are locked.
export const opens = games => Math.min(...games.map(g => Date.parse(g.start))) - 185 * 60e3;

// Hosted checks start fresh each time, so outside picks are kept on disk and those sites are asked at most every 20 minutes.
async function polite(name, date, open, good, fn) {
  if (!process.env.HOSTED) return fn();
  const old = await load('kept-' + name, null); if (old?.date === date && Date.now() - old.at < 20 * 6e4 && !(Date.now() >= open && old.at < open)) return old.value; // the big check always asks again
  const value = await fn(); if (good(value)) await save('kept-' + name, { date, at: Date.now(), value }); return value;
}

export async function buildSlate(today = currentSlate()) {
  const sources = [];
  const { history, missed } = await updateHistory({ withLines: !process.env.HOSTED }) /* old lines are only for the backtest */;
  const [date, games] = await gameDay(today);
  const [inj, covers, guides, ...next] = await Promise.all([
    attempt('ESPN injury report', sources, injuries, null),
    polite('covers', date, opens(games), v => v.status !== 'unavailable', () => coversPicks(date)).catch(e => ({ picks: [], status: 'unavailable', error: e.message })),
    polite('guides', date, opens(games), v => !/failed/.test(v.status?.covers) && !/failed/.test(v.status?.bettingpros), () => outsideGuides(date)).catch(e => ({ all: [], status: { error: e.message } })),
    ...[1, 2, 3, 4, 5, 6].map(n => scoreboard(addDays(date, n)).catch(() => [])),
  ]);
  sources.push({ name: 'ESPN schedule and box scores', status: missed.length ? 'partial' : 'ok', note: missed.length ? `${missed.length} items could not be loaded` : null, at: new Date().toISOString() });

  // Without the injury report no pick is safe to post, so stop and keep the last good version.
  if (!inj) throw new Error('the injury report could not be loaded');
  const S = buildSeason(history, date), statusOf = new Map((inj ?? []).filter(i => i.playerId).map(i => [i.playerId, i]));
  const outIds = new Set((inj ?? []).filter(i => /^(out|injured reserve|suspension)/i.test(i.status)).map(i => i.playerId));
  let noLines = 0;
  const markets = Object.fromEntries(await pool(games, 6, async g => [g.id, await propLines(g.id).catch(() => { noLines++; return {}; })]));
  sources.push({ name: 'DraftKings lines (via ESPN)', status: noLines ? 'partial' : 'ok', note: noLines ? `${noLines} games had no lines` : null, at: new Date().toISOString() });

  // Height, weight and so on barely change, so they are kept for the day.
  const saved = await load('bios', { date: null, players: {} });
  if (saved.date !== date) {
    const ids = [...new Set(games.flatMap(g => [g.home.id, g.away.id]))], got = await pool(ids, 6, id => rosterBios(id).catch(() => null));
    Object.assign(saved.players, ...got.filter(Boolean));
    if (got.every(Boolean)) saved.date = date;
    await save('bios', saved);
  }

  const posted = new Set((await load('tracked', [])).filter(x => x.date === date).map(x => x.id)), players = [];
  for (const g of games) for (const [t, o, home] of [[g.home, g.away, 1], [g.away, g.home, 0]]) {
    const regs = regulars(S, t.id);
    const ids = new Set([...Object.keys(S.logs).filter(id => S.lastTeam[id] === t.id && avg(S.logs[id].slice(0, 10).map(x => x.min)) >= 14), ...Object.keys(markets[g.id]).filter(id => S.lastTeam[id] === t.id)]);
    for (const id of ids) {
      if (outIds.has(id) && !posted.has(id)) continue; // a posted pick stays visible even if the player is ruled out
      const i = statusOf.get(id);
      const p = playerContext(S, id, { gameId: g.id, teamId: t.id, oppId: o.id, oppAbbr: o.abbr, home, spread: g.spread, outIds, regs, injury: i ? { status: i.status, note: i.note, updated: i.updated } : null });
      if (!p?.games.length) continue;
      p.team = t.abbr;
      p.bio = saved.players[id] ?? null;
      p.questionable = regs.filter(r => r.id !== id && !outIds.has(r.id) && statusOf.has(r.id)).map(r => ({ id: r.id, name: r.name }));
      p.starter = p.games.slice(0, 5).filter(x => x.st).length >= 3;
      p.markets = markets[g.id][id] ?? {};
      p.research = covers.picks.filter(x => norm(x.player) === norm(p.name));
      players.push(p);
    }
  }

  // What the check covered, so gaps are visible: games without lines yet, and players with lines we could not place on a team.
  const placed = new Set(players.map(p => p.id)), name = g => `${g.away.abbr} @ ${g.home.abbr}`;
  const coverage = { games: games.length, players: players.filter(p => Object.keys(p.markets).length).length, props: players.reduce((n, p) => n + Object.keys(p.markets).filter(c => CATS[c]).length, 0),
    waiting: games.filter(g => g.state === 'pre' && !Object.keys(markets[g.id]).length).map(name), unplaced: games.reduce((n, g) => n + (g.state === 'pre' ? Object.keys(markets[g.id]).filter(id => !placed.has(id) && !outIds.has(id)).length : 0), 0) };

  // Outside guides first, then the ratings that use them.
  for (const p of players) {
    p.guides = guidesFor(p, guides.all);
    for (const r of p.research) if (!losing(r.analystRecord)) (p.guides[r.cat] ??= []).push({ kind: 'pick', source: r.source, who: r.analyst ?? 'Covers writer', side: r.side, line: r.line, url: r.url, published: r.published, cat: r.cat });
    p.props = Object.fromEntries(Object.keys(CATS).filter(c => p.markets[c]).map(c => [c, evaluate(p, c, p.markets[c])]));
  }

  // Nothing new can become a Best Bet once the scheduled start has passed, even if the game is still listed as upcoming.
  const begun = id => { const g = games.find(g => g.id === id); return g?.state !== 'pre' || Date.parse(g.start) <= Date.now(); }, open = x => !begun(x.p.gameId);
  for (const p of players) if (begun(p.gameId)) for (const e of Object.values(p.props)) if (e.verdict === 'best') e.verdict = 'strong';
  applyLocks(players, await load('tracked', []), date, games);

  // One prop per player: several props on one player are mostly the same bet.
  const rated = onePer(players.flatMap(p => Object.values(p.props).filter(e => ['best', 'strong', 'consider'].includes(e.verdict)).map(ev => ({ p, ev }))));
  const bestOf = v => players.map(p => ({ p, ev: Object.values(p.props).filter(e => e.verdict === v).sort((a, b) => b.edge - a.edge)[0] })).filter(x => x.ev).sort((a, b) => b.ev.edge - a.ev.edge);
  const best = bestOf('best').filter(open), inBest = new Set(best.map(x => x.p.id));
  const strong = bestOf('strong').filter(x => open(x) && !inBest.has(x.p.id)), passed = [...best, ...strong], inStrong = new Set(passed.map(x => x.p.id));
  const combos = (k, pool_) => {
    const out = [], used = new Set();
    const rec = (start, pick) => {
      if (pick.length === k) { const a = assess(pick); if (a.verdict === 'qualified') out.push({ pick, a, score: pick.reduce((s, x) => s + x.ev.edge + (x.ev.verdict === 'best' ? .03 : 0), 0) }); return; }
      for (let i = start; i < pool_.length; i++) rec(i + 1, [...pick, pool_[i]]);
    };
    rec(0, []);
    return out.sort((x, y) => y.score - x.score).filter(c => { if (c.pick.some(x => used.has(x.p.id))) return false; c.pick.forEach(x => used.add(x.p.id)); return true; });
  };
  // Best bets: every open prop rated Best, the same ones Prop finder shows, likeliest first. If nothing reaches it, the strongest Strong picks (three at most). Never a Lean.
  const kept = (await load('tracked', [])).filter(x => x.date === date && x.top && !x.pulled && begun(x.gameId));
  const held = players.flatMap(p => Object.values(p.locked ?? {}).map(ev => ({ p, ev }))).filter(open), isHeld = x => held.some(h => h.p.id === x.p.id && h.ev.cat === x.ev.cat);
  const top = held.length || best.length || kept.some(x => x.tier === 'best') ? [...held, ...rated.filter(x => x.ev.verdict === 'best' && open(x) && !isHeld(x) && !kept.some(k => k.id === x.p.id && k.cat === x.ev.cat))].sort((a, b) => (b.ev.chance ?? 0) - (a.ev.chance ?? 0)) : strong.slice(0, Math.max(0, 3 - kept.length));
  const ref = x => ({ id: x.p.id, cat: x.ev.cat });
  // Parlays use today's live lines, Best Bets first, then Strong. Every leg is healthy, in a different game, with no regular teammate in doubt.
  const legs = passed.filter(x => !x.p.injury && !x.p.questionable.length).slice(0, 12);
  const pairs = combos(2, legs).slice(0, 3).map(c => c.pick.map(ref));
  const trios = combos(3, legs).slice(0, 2).map(c => c.pick.map(ref));

  const isTop = new Set(top.map(x => x.p.id + x.ev.cat));
  const hurt = new Map(players.filter(p => p.injury).map(p => [p.id, p.injury.status]));
  const tracked = await track(date, rated.map(x => ({ ...x, top: isTop.has(x.p.id + x.ev.cat) })), games, history, hurt);
  if (!process.env.HOSTED) await logOutside(date, players, games, history, START).catch(e => console.error('outside log', e.message));
  return { date, today, builtAt: new Date().toISOString(), games, upcoming: next.flat().filter(g => g.seasonType === 2),
    players: players.map(({ games: l, research, ...p }) => ({ ...p, guides: anonymous(p.guides), log: l.map(packGame) })),
    picks: { top: top.map(ref), strong: passed.map(ref), pairs, trios },
    injuries: inj, tracked, early: Date.now() < opens(games), coverage };
}

// A Best Bet stays in Best bets all day at the line it was picked at (p.locked). Prop finder and player pages show the live line instead once it moves.
// The one exception: any injury listing before the start takes the pick out until the player is cleared.
export const locked = x => x.tier === 'best' && x.top && !!x.ev;
export function applyLocks(players, saved, date, games) {
  const by = new Map(players.map(p => [p.id, p])), open = opens(games);
  for (const x of saved) {
    const p = x.date === date && locked(x) && Date.parse(x.savedAt) >= open && by.get(x.id); if (!p || p.gameId !== x.gameId) continue;
    const m = p.markets[x.cat], g = games.find(g => g.id === x.gameId), pre = g?.state === 'pre' && !(Date.parse(g.start) <= Date.now());
    if (pre ? p.injury : x.pulled) continue;
    const ev = { ...x.ev, cat: x.cat, side: x.side, lean: x.side, line: x.line, price: x.price, verdict: 'best', now: pre && m && m.line !== x.line ? m.line : null };
    (p.locked ??= {})[x.cat] = ev;
    if (!m) p.markets[x.cat] = { source: null, over: null, under: null, [x.side]: x.price, line: x.line };
    if (!m || m.line === x.line) p.props[x.cat] = ev;
  }
}

// Two separate records: Best bets, and everything else rated in the Prop finder.
// A pick is saved when first posted and graded against that line and side. A Best Bet is never dropped or changed once picked; a lower rating withdrawn before tip-off is dropped; after tip-off it is frozen.
export async function track(date, shown, games, history, hurt = new Map()) {
  const t = await load('tracked', []), of = new Map(games.map(g => [g.id, g]));
  const pre = new Set(games.filter(g => g.state === 'pre' && Date.parse(g.start) > Date.now()).map(g => g.id));
  const now = x => x.date === date && pre.has(x.gameId), key = x => `${x.id}|${x.cat}|${x.side}`;
  const before = new Map(t.filter(now).map(x => [key(x), x])), open = opens(games), stuck = t.filter(x => now(x) && locked(x) && Date.parse(x.savedAt) >= open), keep = [...t.filter(x => !now(x)), ...stuck], fixed = new Set(stuck.map(x => x.id + x.cat));
  for (const { p, ev, top = false } of shown) if (pre.has(p.gameId) && !fixed.has(p.id + ev.cat)) {
    const x = before.get(key({ id: p.id, cat: ev.cat, side: ev.side }));
    const { ev: _, ...was } = x ?? {};
    // A pick that only now becomes a Best Bet is saved at today's line, not at the line of its earlier, lower rating.
    keep.push(x && !(ev.verdict === 'best' && top) ? { ...was, tier: ev.verdict, top, ...(top && { ev: x.ev ?? ev }) } : { date, gameId: p.gameId, id: p.id, name: p.name, team: p.team, opp: p.opp.abbr, tier: ev.verdict, cat: ev.cat, side: ev.side, line: ev.line, price: ev.price, savedAt: new Date().toISOString(), top, ...(top && { ev }) });
  }
  for (const x of stuck) if (hurt.has(x.id)) x.pulled = hurt.get(x.id); else delete x.pulled;
  for (const x of keep) {
    if (x.ev && x.top) x.warned = (x.ev.checks ?? []).filter(c => !c.ok).map(c => c.note);
    if (x.date !== date) delete x.ev; // the full reasoning is only needed on the day
    if (x.win != null || x.void || x.pulled) continue; // pulled before the start: not a bet, so not in the record
    if (x.date === date && /postpon|cancel/i.test(of.get(x.gameId)?.status ?? '')) { x.void = true; continue; }
    const g = history.games[x.gameId]; if (!g) continue;
    const r = Object.values(g.teams).flatMap(b => b.rows).find(r => r[0] === x.id);
    if (!r) { x.void = true; continue; }
    x.result = stat({ pts: r[3], reb: r[4], ast: r[5], tpm: r[6] }, x.cat);
    const how = grade(x.result, x.line, x.side);
    if (how === 'push') x.void = true; else x.win = how === 'hit';
    if (x.top && x.win === false) x.why = lossReview(x, history);
  }
  await save('tracked', keep);
  const live = keep.filter(x => x.date >= START && !x.pulled), sum = l => { const g = l.filter(x => x.win != null), won = g.filter(x => x.win).length; return { won, lost: g.length - won, open: l.filter(x => x.win == null && !x.void).length }; };
  const isBest = x => x.top && x.tier !== 'consider', tops = live.filter(isBest), rest = live.filter(x => !isBest(x)), slim = l => l.filter(x => x.win != null || x.void).slice(-30).reverse().map(({ ev, ...x }) => x);
  return { since: START, best: { ...sum(tops), picks: slim(tops) }, finder: { all: sum(live.filter(x => x.tier === 'best')), best: sum(rest.filter(x => x.tier === 'best')), strong: sum(rest.filter(x => x.tier === 'strong')), consider: sum(rest.filter(x => x.tier === 'consider')) }, tonight: keep.filter(x => x.date === date && x.top) };
}
