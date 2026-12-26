import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alerts, due, pickLine } from '../server/alerts.js';
const D = '2026-12-26', slate = { date: D, games: [{ start: '2026-12-26T18:00Z' }] }, at = h => Date.parse(`2026-12-26T${h}:00Z`);
const P = (id, name, side, line, cat, o = {}) => ({ date: D, id, name, side, line, cat, tier: 'best', top: true, win: null, ...o });
test('Slack: full list once, then only what is new, pulled or final', () => {
  const a = P('1', 'Player A', 'over', 20.5, 'PTS'), b = P('2', 'Player B', 'under', 1.5, '3PM'), c = P('3', 'SGA', 'under', 39.5, 'PA'); let st = {};
  const go = (l, h) => { const r = alerts(l, slate, st, at(h)); st = r.state; return r.posts.map(p => p.text); };
  assert.deepEqual(go([a, b], '09:17'), []);
  assert.deepEqual(go([a, b], '15:00'), ['*Best Bets: Sat, Dec 26*\nPlayer A Over 20.5 points\nPlayer B Under 1.5 threes']);
  assert.deepEqual(go([a, b], '15:05'), []);
  assert.deepEqual(go([a, b, c], '16:00'), ['*NEW BEST BET!*\nSGA Under 39.5 points + assists']);
  b.pulled = 'Day-To-Day'; assert.deepEqual(go([a, b, c], '16:05'), ['*REMOVED: injury concern*\nPlayer B Under 1.5 threes (Day-To-Day)']); assert.deepEqual(go([a, b, c], '16:10'), []);
  delete b.pulled; assert.match(go([a, b, c], '16:15')[0], /NEW BEST BET!\*\nPlayer B/); assert.deepEqual(go([a, b, c], '16:20'), []);
  Object.assign(a, { win: true, result: 24 }); assert.deepEqual(go([a, b, c], '21:00'), []);
  b.void = true; Object.assign(c, { win: false, result: 45 }); const end = go([a, b, c], '22:00'); assert.equal(end.length, 1); assert.match(end[0], /Results: Sat, Dec 26[^]*✅ Player A[^]*➖ Player B[^]*❌ SGA[^]*1 hit, 1 missed/);
  assert.deepEqual(go([a, b, c], '22:05'), []);
});
test('Slack: a failed post is tried again, because its state was never saved', () => {
  const a = P('1', 'A & <B>', 'over', 1.5, '3PM'), st = {}; const one = alerts([a], slate, st, at('15:00')); assert.deepEqual(st, {}); assert.equal(alerts([a], slate, st, at('15:05')).posts.length, 1);
  assert.equal(one.posts[0].state[D].seen.length, 1); assert.match(pickLine(a), /A &amp; &lt;B&gt;/);
});
test('checks run in the game window, on a new day, and rarely otherwise', () => {
  const m = { today: D, builtAt: '2026-12-26T14:00:00Z', starts: ['2026-12-26T18:00Z', '2026-12-27T03:30Z'], allFinal: false, open: 2 };
  assert.equal(due(null, D), true); assert.equal(due(m, D, at('14:30')), false); assert.equal(due(m, D, at('14:56')), true); assert.equal(due(m, '2026-12-27', at('14:30')), true);
  assert.equal(due(m, D, at('14:54')), false);
  const done = { ...m, builtAt: '2026-12-26T23:00:00Z', allFinal: true }; assert.equal(due({ ...done, open: 0 }, D, at('23:05')), false); assert.equal(due({ ...done, open: 0 }, D, at('23:56')), true, 'hourly after the last game'); assert.equal(due({ ...m, builtAt: '2026-12-26T14:00:00Z', ungraded: 1 }, D, at('14:05')), true, 'a missing result'); assert.equal(due({ ...done, open: 1 }, D, at('23:05')), true);
});
