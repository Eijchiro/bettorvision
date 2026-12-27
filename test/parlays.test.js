import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
process.env.DATA_DIR = mkdtempSync('/tmp/bv-parlay-');
const { combos, fallback, gradeParlay, trackParlays } = await import('../server/parlays.js'), { gameDay } = await import('../server/slate.js');
const N = Date.parse('2027-01-05T18:00Z'), start = new Date(N + 2 * 36e5).toISOString(), games = ['a', 'b', 'c', 'd'].map(id => ({ id, state: 'pre', start, status: '' }));
const mk = (id, gameId, verdict, chance, line = 1.5) => ({ p: { id, name: 'P' + id, team: 'T' + gameId, teamId: 't' + gameId, opp: { abbr: 'X' }, home: true, gameId, games: [] }, ev: { cat: '3PM', side: 'over', line, price: -120, verdict, chance } });
const ids = l => l.map(c => (c.pick ?? c.legs).map(x => x.p?.id ?? x.id).join('+'));
test('parlays: different games, no repeats, likeliest first, Leans last and never two', () => {
  const pool = [mk('1', 'a', 'best', .6), mk('2', 'a', 'strong', .7), mk('3', 'b', 'strong', .58), mk('4', 'c', 'consider', .75), mk('5', 'd', 'consider', .74)];
  assert.deepEqual(ids(combos(2, pool)), ['2+3', '1+4']); assert.deepEqual(ids(combos(3, pool)), ['2+3+4']); assert.deepEqual(combos(2, pool.slice(3)), [], 'two Leans never pair');
});
test('parlays: early ones float, then lock, get pulled for injury, and are graded leg by leg', async () => {
  const pool = [mk('1', 'a', 'best', .6), mk('2', 'b', 'strong', .6)], go = o => trackParlays({ date: '2027-01-05', games, pool, history: { games: {} }, open: N, now: N, ...o });
  assert.equal((await go({ now: N - 1 })).today.length, 1); assert.equal((await go({ pool: [], now: N - 1 })).today.length, 0, 'an early look is not saved');
  await go(); const moved = await go({ pool: [mk('1', 'a', 'consider', .5, 2.5), mk('2', 'b', 'strong', .6)] }); assert.deepEqual(moved.today.map(x => x.legs[0].line), [1.5], 'keeps its line');
  const more = await go({ pool: [...pool, mk('3', 'c', 'strong', .6), mk('4', 'd', 'strong', .6)] }); assert.deepEqual(ids(more.today), ['1+2', '3+4', '1+2+3']);
  const sick = await go({ hurt: new Map([['4', 'Out']]), pool: [] }); assert.deepEqual(ids(sick.today), ['1+2', '1+2+3']); assert.equal(sick.doubles.open, 1);
  const row = (id, tpm) => [id, 1, 30, 0, 0, 0, tpm, 0, 0, 0, 0, 0, 0, 0, 0, 0], box = (...r) => ({ teams: { x: { rows: r } } });
  const end = await go({ pool: [], now: N + 9 * 36e5, games: games.map(g => ({ ...g, state: 'post' })), history: { games: { a: box(row('1', 3)), b: box(row('2', 2)), c: box(row('3', 0)) } } });
  assert.deepEqual([end.doubles.won, end.doubles.lost, end.triples.won, end.triples.lost], [1, 0, 0, 1]); assert.equal(end.past.length, 2); assert.equal(end.past.find(x => x.legs.length === 3).legs[2].result, 0);
});
test('parlays: a void leg drops out, and the day changes as soon as the last game ends', async () => {
  assert.equal(gradeParlay({ legs: [{ void: true }, { win: true }] }).win, true); assert.equal(gradeParlay({ legs: [{ void: true }, { void: true }] }).void, true); assert.equal(gradeParlay({ legs: [{ win: true }, {}] }).win, undefined);
  const board = m => async d => (m[d] ?? []).map(state => ({ state })), day = async (m, t = '2027-01-05') => (await gameDay(t, board(m)))[0];
  assert.equal(await day({ '2027-01-05': ['post', 'in'], '2027-01-06': ['pre'] }), '2027-01-05'); assert.equal(await day({ '2027-01-05': ['post', 'post'], '2027-01-06': ['pre'] }), '2027-01-06', 'right after the last game'); assert.equal(await day({ '2027-01-05': ['post'], '2027-01-08': ['pre'] }), '2027-01-08'); assert.equal(await day({ '2027-01-05': ['post'] }), '2027-01-05', 'season over');
});
test('parlays: a day is never empty when there are lines, and the fallback is marked riskier', async () => {
  const spare = [mk('7', 'a', 'none', .56), mk('8', 'a', 'consider', .6), mk('9', 'b', 'none', .53)], go = o => trackParlays({ date: '2027-02-01', games, pool: [], spare, history: { games: {} }, open: N, now: N, ...o });
  const t = (await go()).today; assert.deepEqual([ids(t), t[0].risky], [['8+9'], true]); assert.equal((await go()).today.length, 1, 'only one');
  const up = await go({ pool: [mk('1', 'a', 'best', .6), mk('2', 'b', 'strong', .6)] }); assert.equal(up.today.length, 2, 'a real one is still added later');
  assert.deepEqual(fallback(spare.slice(0, 2)).map(x => x.p.id), ['8', '7'], 'one game on the slate'); assert.equal(fallback([]), null);
  const doubt = x => ({ ...x, p: { ...x.p, questionable: [{ name: 'Mate' }] } }), only = o => trackParlays({ date: '2027-02-03', games, pool: [], history: { games: {} }, open: N + 1, now: N, ...o });
  assert.deepEqual(ids((await only({ spare: [doubt(spare[1]), doubt(spare[2])] })).today), ['8+9'], 'teammates in doubt everywhere: still one'); assert.deepEqual(ids((await only({ spare: [doubt(spare[1]), spare[0], spare[2]] })).today), ['7+9'], 'players without that doubt come first');
});
test('your own parlay: Strong, Good, Consider, Bad or Avoid', async () => {
  const { rateParlay, takeSide } = await import('../shared/engine.js'), at = (...l) => rateParlay(l)?.level ?? null, A = mk('1', 'a', 'best', .6), B = mk('2', 'b', 'strong', .6), L = mk('3', 'c', 'consider', .55), M = mk('4', 'd', 'consider', .55), Z = mk('5', 'd', 'none', .5), X = mk('6', 'd', 'avoid', .5), C = mk('9', 'c', 'strong', .6), D = mk('8', 'd', 'strong', .6);
  assert.deepEqual([at(A), at(A, B), at(A, B, C), at(A, L), at(L, M), at(A, L, M), at(A, Z), at(A, X), at(A, B, C, D)], [null, 'strong', 'strong', 'good', 'consider', 'consider', 'bad', 'avoid', 'bad']);
  assert.equal(at(A, mk('7', 'a', 'strong', .6)), 'good', 'same game'); assert.equal(at(A, { ...A, ev: { ...A.ev, cat: 'PTS' } }), 'bad', 'same player');
  const hurt = s => ({ ...B, p: { ...B.p, injury: { status: s } } }); assert.deepEqual([at(A, hurt('Out')), at(A, hurt('Day-To-Day'))], ['avoid', 'bad']);
  const e = { lean: 'over', side: 'over', verdict: 'strong', chance: .6, price: -120, line: 1.5 }, u = takeSide(e, 'under', { over: -120, under: 100 }); assert.deepEqual([u.verdict, u.price, Math.round(u.chance * 100)], ['avoid', 100, 40]); assert.equal(takeSide(e).verdict, 'strong'); assert.equal(takeSide({ ...e, side: null, verdict: 'none' }, 'under').side, 'under');
});
