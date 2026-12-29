import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, assess, pOver, implied, correlation } from '../shared/engine.js';
import { parseProps } from '../server/espn.js';
import { parsePick, norm, articleLinks } from '../server/covers.js';
import { buildSeason } from '../server/context.js';

const games = (n, pts, min = 32) => Array.from({ length: n }, (_, i) => ({ id: 'g' + i, date: '2026-11-01', opp: 'AAA', home: i % 2, st: 1, min, pts: pts(i), reb: 5, ast: 5, tpm: 2, tpa: 5, fga: 15, fta: 4, margin: 3 }));
const player = (o = {}) => ({ id: '1', name: 'Test Player', gameId: 'x', teamId: 't', spread: -3, posName: 'guards', games: games(20, i => 18 + i % 4), opp: { abbr: 'OPP', pace: 1, allow: { pts: 1, reb: 1, ast: 1, tpm: 1 } }, newAbsence: [], questionable: [], ...o });
const mk = (line, over = -110, under = -110) => ({ line, over, under });

test('probability matches a known Poisson value', () => assert.ok(Math.abs(pOver(2, 2, 1.5) - 0.59399) < 1e-4));
test('implied probability handles both price signs', () => { assert.equal(implied(100), .5); assert.ok(Math.abs(implied(-150) - .6) < 1e-9); });
test('no line means no verdict', () => { const e = evaluate(player(), 'PTS', null); assert.equal(e.verdict, 'none'); assert.equal(e.side, null); });
test('too few games means no verdict', () => assert.equal(evaluate(player({ games: games(4, () => 20) }), 'PTS', mk(10.5)).verdict, 'none'));
const backed = (side, line) => ({ PTS: [{ source: 'a', kind: 'pick', side, line }] }); // one outside pick on this side
const hits = (n, total = 20) => games(total, i => (i % 10 < n ? 18 : 14)); // the misses are the oldest of each 10
const tier = (n, o = {}, m = mk(16.5)) => evaluate(player({ games: hits(n), guides: backed('over', m.line), ...o }), 'PTS', m);
test('Best needs 8 of 10 and at least a 60% chance, even for a perfect streak', () => {
  const good = mk(16.5, -190, 155);
  assert.equal(tier(7).verdict, 'strong'); assert.equal(tier(7, {}, good).verdict, 'strong'); assert.equal(tier(8, {}, good).verdict, 'best'); assert.equal(tier(10, {}, good).verdict, 'best');
  assert.ok(!['strong', 'best'].includes(tier(6, {}, mk(16.5, -250, 200)).verdict)); // the book likes it, the hit rate does not
  assert.equal(tier(8, {}, mk(16.5, -125, 105)).verdict, 'strong'); assert.equal(tier(10, {}, mk(16.5, -110, -110)).verdict, 'strong', '10 of 10 below 60% is Strong');
});
test('Best needs our projection on the same side and enough games with the lineup', () => {
  const m = mk(14.5), up = (k, n) => evaluate(player({ ...lineupOf(k, n, 20), guides: backed('over', 14.5) }), 'PTS', m);
  assert.ok(up(4, 5).lineup.lift); assert.notEqual(up(4, 5).verdict, 'best');            // five games are too few for Best
  const low = evaluate(player({ games: games(30, i => (i < 10 && i % 5 ? 17 : 6)), guides: backed('over', 16.5) }), 'PTS', mk(16.5)); // 8 of 10, but we project under
  assert.equal(low.h10, 8); assert.ok(low.proj < 16.5); assert.notEqual(low.verdict, 'best');
});
const lineupOf = (k, n, all = 12) => { const g = games(all, i => (i < n ? (i < k ? 20 : 14) : 14)); return { games: g, lineup: { ids: g.slice(0, n).map(x => x.id), out: ['Star One', 'Star Two'], in: [] } }; };
test('a strong record with tonight\'s lineup is the one exception to 7 of 10', () => {
  const with_ = lineupOf(4, 5), e = evaluate(player({ ...with_, boost: { games: 5, min: 8 } }), 'PTS', mk(14.5)); assert.equal(e.h10, 4); assert.equal(e.side, 'over'); assert.ok(e.lineup.lift); assert.ok(['strong', 'best'].includes(e.verdict)); assert.match(e.pros[0], /4 of 5 games with Star One and Star Two out/);
  assert.notEqual(evaluate(player(lineupOf(3, 3)), 'PTS', mk(16.5)).side, 'over');     // three games are not enough
});
test('a good last 10 that came with a different lineup is held back', () => {
  const g = hits(8), e = evaluate(player({ games: g, lineup: { ids: g.filter(x => x.pts < 16).slice(0, 4).map(x => x.id), out: ['Star'], in: [] } }), 'PTS', mk(16.5));
  assert.ok(!e.checks.find(c => /lineup as tonight/.test(c.label)).ok); assert.notEqual(e.verdict, 'best');
});
test('an opponent in form counts against an over, not an under', () => {
  const opp = { abbr: 'OPP', pace: 1, allow: { pts: 1, reb: 1, ast: 1, tpm: 1 }, form: { n: 10, w: 8, streak: 5, drtg: 100, rank: 4 } }, f = e => e.checks.find(c => c.label === 'Opponent form').ok;
  assert.ok(!f(tier(8, { opp }))); assert.ok(f(tier(2, { opp })));
});
test('an injury listing can never be Strong', () => assert.notEqual(evaluate(player({ injury: { status: 'Day-To-Day' } }), 'PTS', mk(16.5)).verdict, 'strong'));
test('a new teammate absence works against an under, not an over', () => { const f = l => evaluate(player({ newAbsence: [{ id: '9', name: 'Star' }] }), 'PTS', mk(l)), ok = e => e.checks.at(-1).ok; const o = f(16.5), u = f(23.5); assert.equal(o.lean, 'over'); assert.ok(ok(o)); assert.equal(u.lean, 'under'); assert.ok(!ok(u)); assert.notEqual(u.verdict, 'best'); });
test('blowout risk is flagged on an over', () => assert.ok(!evaluate(player({ spread: -14 }), 'PTS', mk(16.5)).checks.find(c => /Blowout/.test(c.label)).ok));
test('hit rate alone is not enough', () => assert.ok(!['strong', 'best'].includes(tier(8, { spread: -14, returning: true, opp: { abbr: 'OPP', pace: 1, allow: { pts: .85, reb: 1, ast: 1, tpm: 1 } } }).verdict)));

test('minutes moving against the pick are flagged', () => { const g = games(20, i => 18 + i % 4).map((x, i) => ({ ...x, min: i < 5 ? 38 : 28 })); const e = evaluate(player({ games: g }), 'PTS', mk(27.5)); assert.equal(e.lean, 'under'); assert.ok(!e.checks[1].ok); });

const leg = (o, cat = 'PTS') => { const p = player(o); return { p, ev: evaluate(p, cat, mk(16.5, -165, 135)) }; };
test('different games are compatible, same player is not', () => {
  assert.equal(assess([leg({ id: '1', gameId: 'a' }), leg({ id: '2', gameId: 'b' })]).verdict, 'qualified');
  assert.equal(assess([leg({ id: '1' }), leg({ id: '1' })]).verdict, 'not');
});
test('same-game legs are never fully compatible', () => assert.notEqual(assess([leg({ id: '1', teamId: 'a' }), leg({ id: '2', teamId: 'b' })]).verdict, 'qualified'));
test('correlation needs enough shared games', () => assert.equal(correlation(player({ games: games(5, i => i) }), 'PTS', player({ games: games(5, i => i) }), 'PTS').r, null));

test('ESPN prop rows: pairs kept, unpaired and unknown markets dropped', () => {
  const row = (id, type, line, price) => ({ athlete: { $ref: `http://x/athletes/${id}?a` }, type: { name: type }, odds: { american: { value: price } }, current: { target: { value: line } }, lastUpdated: 't' });
  const r = parseProps([row(7, 'Total Points', 20.5, '-115'), row(7, 'Total Points', 20.5, 'EVEN'), row(8, 'Total Points', 9.5, '-110'), row(7, 'Points Milestones', 25, '+200')]);
  assert.deepEqual(Object.keys(r), ['7']); assert.equal(r[7].PTS.over, -115); assert.equal(r[7].PTS.under, 100);
});
test('Covers picks parse in every published form', () => {
  assert.deepEqual(parsePick('Collin Murray-Boyles Over 2.5 assists (play to 57%)'), { player: 'Collin Murray-Boyles', side: 'over', line: 2.5, cat: 'AST' });
  assert.deepEqual(parsePick('Yaxel Lendeborg 20+ points (No) (play to 50%)'), { player: 'Yaxel Lendeborg', side: 'under', line: 19.5, cat: 'PTS' });
  assert.equal(parsePick('Knicks -4.5'), null);
});
test('names match across accents and suffixes', () => assert.equal(norm('Luka Dončić'), norm('Luka Doncic')));
test('season context never sees games on or after the date', () => {
  const t = (id) => ({ rows: [[id, 1, 30, 20, 5, 5, 2, 5, 8, 15, 2, 2, 1, 1]], out: [] }), g = (id, date) => ({ id, date, start: date + 'T00:00Z', home: { id: 'h', abbr: 'H', score: 1 }, away: { id: 'a', abbr: 'A', score: 2 }, teams: { h: t('p1'), a: t('p2') } });
  const S = buildSeason({ games: { 1: g('1', '2026-11-01'), 2: g('2', '2026-11-05') }, players: { p1: { pos: 'G' }, p2: { pos: 'C' } } }, '2026-11-05');
  assert.equal(S.logs.p1.length, 1);
});
test('Covers articles are found with or without a weekday in the address', () => {
  const html = '<a href="/nba/player-props-wednesday-dec-23-2026"></a><a href="https://www.covers.com/nba/top-picks-dec-23-2026"></a><a href="/nba/top-picks-dec-22-2026"></a><a href="/nba/nuggets-vs-lakers-player-props-computer-projections-dec-23-2026"></a>';
  assert.deepEqual(articleLinks(html, 'dec-23-2026'), ['https://www.covers.com/nba/player-props-wednesday-dec-23-2026', 'https://www.covers.com/nba/top-picks-dec-23-2026']);
});

const elite = o => player({ games: games(20, i => 19 + i % 3), opp: { abbr: 'OPP', pace: 1, allow: { pts: 1.05, reb: 1, ast: 1, tpm: 1 } }, guides: backed('over', 18.5), ...o });
const sure = mk(18.5, -220, 180);
test('Best needs every safety check', () => { const e = evaluate(elite(), 'PTS', sure); assert.equal(e.verdict, 'best'); assert.ok(e.bestChecks.every(c => c.ok)); });
test('a teammate in doubt blocks Best, even with outside support', () => {
  const q = [{ id: '9', name: 'Big Star' }], f = o => evaluate(elite({ questionable: q, ...o }), 'PTS', sure);
  for (const o of [{ guides: {} }, {}, { injury: { status: 'Day-To-Day' } }]) assert.notEqual(f(o).verdict, 'best'); assert.equal(f({}).verdict, 'strong');
});
test('moving the line moves the chance the right way, from the listed odds', () => {
  const p = elite({ markets: { PTS: sure } }), c = l => { const e = evaluate(p, 'PTS', { line: l }); return e.lean === 'over' ? e.chance : 1 - e.chance; };
  assert.ok(c(16.5) > c(18.5) && c(18.5) > c(20.5) && c(20.5) > c(24.5)); assert.ok(Math.abs(c(18.5) - evaluate(p, 'PTS', sure).chance) < 1e-9);
});
test('games with a new team count more than the old ones', () => {
  const g = games(20, i => (i < 7 ? 11 : 19)).map((x, i) => ({ ...x, team: i < 7 ? 't' : 'old' })), f = x => evaluate(player({ games: x }), 'PTS', mk(15.5)), c = e => (e.lean === 'under' ? e.chance : 1 - e.chance);
  assert.ok(c(f(g)) > c(f(g.map(x => ({ ...x, team: 't' })))) + .03);
});
test('one prop per player, two only when both are Best, best first', () => {
  const x = (id, verdict, chance) => ({ p: { id }, ev: { verdict, chance } });
  assert.deepEqual(onePer([x('a', 'consider', .57), x('a', 'strong', .6), x('b', 'best', .64), x('b', 'best', .7), x('b', 'strong', .62), x('c', 'strong', .61)]).map(y => y.p.id + y.ev.chance), ['b0.7', 'b0.64', 'c0.61', 'a0.6']);
});

// ---- lines without ratings, and grading
import { onePer, LINES, CATS, grade, stat } from '../shared/engine.js';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
test('steals and blocks have lines but are never rated', () => { assert.ok(LINES.STL && LINES.BLK); assert.ok(!CATS.STL && !CATS.BLK); assert.equal(stat({ stl: 2 }, 'STL'), 2); });
test('grade covers hit, miss and push on both sides', () => { assert.deepEqual([[12, 9.5, 'over'], [9, 9.5, 'over'], [9, 9.5, 'under'], [12, 9.5, 'under'], [10, 10, 'over'], [10, 10, 'under']].map(a => grade(...a)), ['hit', 'miss', 'hit', 'miss', 'push', 'push']); });
test('a pick keeps the line it was posted at, is graded on it, and Best bets and Prop finder records stay separate', async () => {
  process.env.DATA_DIR = await mkdtemp(tmpdir() + '/bv-');
  const { track } = await import('../server/slate.js?t=1').catch(() => import('../server/slate.js'));
  const store = await import('../server/store.js'); const file = store.DATA.replace(/\/$/, '') + '/tracked.json';
  if (!store.DATA.includes('/bv-')) return assert.fail('test must not touch real data');
  const p = id => ({ id, name: 'P' + id, team: 'AAA', opp: { abbr: 'BBB' }, gameId: 'g', games: [] }), ev = (line, verdict, side = 'over') => ({ cat: 'PTS', side, line, price: -110, verdict });
  const soon = [{ id: 'g', state: 'pre', start: new Date(Date.now() + 36e5).toISOString(), status: '' }], none = { games: {} };
  await track('2026-12-25', [{ p: p('1'), ev: ev(9.5, 'strong'), top: true }, { p: p('2'), ev: ev(20, 'consider') }, { p: p('5'), ev: ev(9.5, 'consider') }, { p: p('3'), ev: ev(5.5, 'strong') }, { p: p('4'), ev: ev(5.5, 'best'), top: true }], soon, none);
  await track('2026-12-25', [{ p: p('1'), ev: ev(12.5, 'strong'), top: true }, { p: p('2'), ev: ev(20, 'consider') }, { p: p('5'), ev: ev(9.5, 'consider') }, { p: p('4'), ev: ev(5.5, 'best'), top: true }], soon, none);
  const saved = JSON.parse(await readFile(file, 'utf8')); assert.equal(saved.find(x => x.id === '1').line, 9.5); assert.ok(!saved.some(x => x.id === '3'), 'withdrawn before tip-off');
  const row = (id, pts) => [id, 1, 30, pts, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], done = [{ ...soon[0], state: 'post', status: 'Final', start: new Date(Date.now() - 36e5).toISOString() }];
  const t = await track('2026-12-25', [], done, { games: { g: { teams: { a: { rows: [row('1', 12), row('2', 20), row('5', 4)] } } } } });
  assert.deepEqual([t.best.won, t.best.lost], [1, 0]); assert.deepEqual([t.finder.consider.won, t.finder.consider.lost], [0, 1]); assert.equal(t.finder.strong.won, 0); assert.deepEqual([t.finder.all.won, t.finder.all.lost], [0, 0], 'only Best Bets count');
  const all = Object.fromEntries(JSON.parse(await readFile(file, 'utf8')).map(x => [x.id, x])); assert.equal(all[1].result, 12); assert.ok(all[2].void && all[2].result === 20, 'push'); assert.ok(all[4].void && all[4].result == null, 'did not play');
  assert.equal(t.since, '2026-12-24'); assert.equal((await track('2026-12-26', [], [], { games: {} })).tonight.length, 0);
});
test('a Best Bet is locked for the day: same line and side after the market moves or the rating drops', async () => {
  const { applyLocks, track } = await import('../server/slate.js');
  const store = await import('../server/store.js'); assert.ok(store.DATA.includes('/bv-'), 'must not touch real data');
  const games = [{ id: 'L', state: 'pre', start: new Date(Date.now() + 36e5).toISOString(), status: '' }], none = { games: {} }, D = '2027-01-05';
  const mk = (line, side, verdict) => { const ev = { cat: '3PM', side, lean: side, line, price: -150, verdict }; return { id: 'w', name: 'W', team: 'A', opp: { abbr: 'B' }, gameId: 'L', games: [], markets: { '3PM': { line, over: -150, under: 120 } }, props: { '3PM': ev } }; };
  const run = async (p, hurt) => { applyLocks([p], await store.load('tracked', []), D, games); const ev = p.props['3PM']; return track(D, ev.verdict === 'none' ? [] : [{ p, ev, top: ev.verdict === 'best' }], games, none, hurt); };
  await run(mk(1.5, 'over', 'strong')); const a = await run(mk(2.5, 'over', 'best')); assert.equal(a.tonight.at(-1).line, 2.5, 'an upgrade is saved at the current line');
  for (const [l, s, v] of [[3.5, 'under', 'consider'], [3.5, 'over', 'none']]) {
    const p = mk(l, s, v), t = await run(p), e = p.locked['3PM'], mine = t.tonight.filter(x => x.id === 'w');
    assert.deepEqual([e.verdict, e.side, e.line, e.now], ['best', 'over', 2.5, 3.5]); assert.deepEqual([p.props['3PM'].line, p.props['3PM'].verdict], [3.5, v], 'Prop finder follows the live line');
    assert.deepEqual(mine.map(x => [x.side, x.line, x.tier]), [['over', 2.5, 'best']]);
  }
  const same = mk(2.5, 'over', 'strong'); await run(same); assert.equal(same.props['3PM'].verdict, 'best', 'same line, same rating everywhere');
  const sick = { ...mk(2.5, 'over', 'consider'), injury: { status: 'Day-To-Day' } }, off = await run(sick, new Map([['w', 'Day-To-Day']]));
  assert.equal(sick.locked, undefined, 'an injury listing takes it out'); assert.equal(off.tonight.at(-1).pulled, 'Day-To-Day'); assert.equal(off.best.open, 0);
  const well = mk(2.5, 'over', 'strong'), back = await run(well); assert.equal(well.locked['3PM'].line, 2.5, 'back once cleared'); assert.equal(back.tonight.at(-1).pulled, undefined);
  assert.equal((await track(D, [], games, none)).tonight.filter(x => x.id === 'w').length, 1, 'kept even if the prop disappears');
  // Before the big check nothing is locked: the pick follows the line, and can go away.
  const E = '2027-01-06', far = [{ id: 'L', state: 'pre', start: new Date(Date.now() + 9 * 36e5).toISOString(), status: '' }], soon = [{ ...far[0], start: games[0].start }];
  const step = async (p, gs) => { applyLocks([p], await store.load('tracked', []), E, gs); const ev = p.props['3PM']; return (await track(E, [{ p, ev, top: ev.verdict === 'best' }], gs, none)).tonight.filter(x => x.id === 'w'); };
  await step(mk(1.5, 'over', 'best'), far); assert.deepEqual((await step(mk(2.5, 'over', 'best'), far)).map(x => x.line), [2.5]);
  const all = await store.load('tracked', []); for (const x of all) if (x.date === E) x.savedAt = new Date(Date.now() - 8 * 36e5).toISOString(); await store.save('tracked', all);
  const big = mk(2.5, 'over', 'strong'); assert.deepEqual((await step(big, soon)), [], 'the big check decides again, so a weaker pick leaves Best bets'); assert.equal(big.locked, undefined);
});

test('outside guides can hold a rating back or support it, and only count at a line they cover', async () => {
  const { stance } = await import('../shared/engine.js');
  const pick = { kind: 'pick', side: 'over', line: 6.5 }, model = { kind: 'model', proj: 11.3 };
  assert.deepEqual([stance(pick, 'over', 6.5), stance(pick, 'over', 5.5), stance(pick, 'over', 7.5), stance(pick, 'under', 6.5)], [1, 1, 0, -1]);
  assert.deepEqual([stance(model, 'over', 9.5), stance(model, 'under', 9.5), stance(model, 'over', 11.5), stance(model, 'over', 14.5)], [1, -1, 0, -1]);
});
test('outside picks attach by full name, and Covers combo projections use only Covers numbers', async () => {
  const { guidesFor } = await import('../server/guides.js'), m = (source, cat, proj) => ({ player: 'Seth Curry', kind: 'model', source, cat, proj, url: 'u' });
  const all = [m('BettingPros', 'PTS', 99), m('Covers', 'PTS', 10), m('Covers', 'REB', 3), m('BettingPros', 'PR', 14)];
  const g = guidesFor({ name: 'Seth Curry' }, all); assert.deepEqual(g.PR.map(x => [x.source, x.proj]), [['BettingPros', 14], ['Covers', 13]]);
  assert.deepEqual(guidesFor({ name: 'Stephen Curry' }, all), {});
});

test('a star ruled out counts as a new absence even if they also missed one recent game', async () => {
  const { playerContext } = await import('../server/context.js');
  const g = i => ({ id: 'g' + i, team: 'T', min: 30, pts: 20, reb: 4, ast: 5, tpm: 2 }), games = Array.from({ length: 10 }, (_, i) => g(i));
  const S = out => ({ players: { a: { name: 'A B', pos: 'G' }, z: { name: 'Star Z', pos: 'G' } }, logs: { a: games }, league: { G: {}, pace: 1 }, teams: { T: { games: games.map((x, i) => ({ id: x.id, min: out.includes(i) ? { a: 30 } : { a: 30, z: 35 } })) } } });
  const ctx = out => playerContext(S(out), 'a', { gameId: 'n', teamId: 'T', oppId: 'O', oppAbbr: 'O', home: 1, outIds: new Set(['z']), regs: [{ id: 'z', name: 'Star Z' }] }).newAbsence.length;
  assert.deepEqual([ctx([]), ctx([0]), ctx([0, 1, 2, 3, 4, 5])], [1, 1, 0]);
});

test('a pick is read the same way from every site layout', async () => {
  const { readLine, urlDate } = await import('../server/sites.js'), f = l => { const p = readLine(l); return p && [p.player, p.side, p.line, p.cat, p.price].join(); };
  assert.equal(f('Best NBA Christmas Day Player Prop Bet: Karl-Anthony Towns (NYK) Over 18.5 Points in Spurs vs Knicks (-112)'), 'Karl-Anthony Towns,over,18.5,PTS,-112');
  assert.equal(f('Dylan Harper Player Prop Pick: OVER 17.5 Points (-118) vs New York Knicks'), 'Dylan Harper,over,17.5,PTS,-118');
  assert.equal(f('Aday Mara over 20.5 points + rebounds vs. Detroit Pistons (-118)'), 'Aday Mara,over,20.5,PR,-118');
  assert.equal(f('Anthony Davis 25+ Points (+112)'), 'Anthony Davis,over,24.5,PTS,112');
  assert.equal(f('Under 221.5 Total Points (-104)'), null); assert.equal(f('Play to: Over 27.5'), null);
  assert.deepEqual(['/a-wednesday-12-23-26/', '/b-friday-dec-18-152380', '/c-december-23-2026-4518885', '/christmas-day-x-2026/', '/none'].map(u => urlDate(u, '2026')), ['2026-12-23', '2026-12-18', '2026-12-23', '2026-12-25', null]);
});
test('each outside source counts once', async () => {
  const { consensus } = await import('../shared/engine.js'), x = (source, side) => ({ source, kind: 'pick', side, line: 20.5 });
  assert.deepEqual(consensus([x('a', 'over'), x('a', 'over'), x('b', 'under')], 'over', 20.5), { yes: 1, no: 1 });
});

test('our own analysis can stand alone, and says so', () => {
  const x = (source, side) => ({ source, kind: 'pick', side, line: 18.5 }), f = (...PTS) => evaluate(elite({ guides: { PTS } }), 'PTS', sure).verdict;
  assert.equal(f(x('a', 'over')), 'best'); assert.equal(f(), 'best');
  const g = (...PTS) => evaluate(elite({ guides: { PTS } }), 'PTS', sure);
  assert.equal(g(x('a', 'over')).aiOnly, false); assert.equal(g().aiOnly, true); assert.equal(g(x('a', 'under')).aiOnly, true);
  assert.equal(g().warning, 'AI analysis only'); assert.equal(g(x('a', 'over')).warning, null);
});

test('a bigger role needs more shots, more minutes and a teammate out, and never changes the rating', async () => {
  const { biggerRole } = await import('../server/context.js'), log = (n, f) => Array.from({ length: n }, (_, i) => ({ team: 't', pts: 10, ...f(i) }));
  const S = { lastTeam: { a: 't', b: 't' }, players: { b: { name: 'Star' } }, logs: { a: log(15, i => (i < 5 ? { fga: 12, min: 30 } : { fga: 8, min: 24 })), b: log(3, () => ({ min: 31, fga: 14 })) } };
  assert.deepEqual(biggerRole(S, 'a', 't', new Set(['b'])).out, ['Star']); assert.equal(biggerRole(S, 'a', 't', new Set()), null);
  const role = biggerRole(S, 'a', 't', new Set(['b'])); for (const n of [6, 7, 8]) assert.equal(tier(n, { role }).verdict, tier(n).verdict);
});

test('RotoBaller articles are dated from their address, id and all', async () => {
  const { urlDate, links, SITES, readLine } = await import('../server/sites.js'), u = 'https://www.rotoballer.com/best-nba-player-prop-bets-for-today-12-23-26/2028984';
  assert.equal(urlDate(u, '2026'), '2026-12-23'); assert.deepEqual(links(`<a href="${u}">`, SITES.rotoballer), [u]);
  const p = readLine('Collin Murray-Boyles OVER 9.5 Rebounds + Assists (-110 Fanatics)'); assert.deepEqual([p.player, p.side, p.line, p.cat, p.price], ['Collin Murray-Boyles', 'over', 9.5, 'RA', -110]);
});

test('BettingPros: public projection and side only, for the right date', async () => {
  const { parseBettingPros } = await import('../server/guides.js');
  const row = { market_id: 156, participant: { name: 'A B' }, over: { line: 9.5 }, under: { line: 9.5 }, projection: { recommended_side: 'under', value: 6, bet_rating: 5 } };
  const html = `<script type="application/json" class="island-props">${JSON.stringify({ date: '2026-12-25', d: { props: [row, { ...row, market_id: 999 }] } })}</script>`;
  const l = parseBettingPros(html, '2026-12-25', 'u'); assert.equal(l.length, 1); assert.deepEqual([l[0].side, l[0].line, l[0].proj, l[0].cat, 'bet_rating' in l[0]], ['under', 9.5, 6, 'PTS', false]);
  assert.deepEqual(parseBettingPros(html, '2026-12-26', 'u'), []);
});
test('writers with a losing props record get no vote', async () => {
  const { losing } = await import('../server/covers.js');
  assert.equal(losing('57-61, -10.81 units'), true); assert.equal(losing('42-34, +2.77 units'), false); assert.equal(losing('6-8, -2.85 units'), false); assert.equal(losing(null), false);
});
test('top option note: splits by the missing star, and stays quiet when nothing is new', async () => {
  const { topOption } = await import('../server/context.js');
  const g = (id, fga, pts) => ({ id, team: 't', fga, fta: 0, pts, reb: 4, ast: 5, tpm: 2, min: 35 });
  const S = { logs: { a: [g(9, 26, 32), g(8, 26, 30), g(7, 26, 28), ...[6, 5, 4, 3, 2, 1].map(i => g(i, 16, 20))], b: [6, 5, 4, 3, 2, 1].map(i => g(i, 28, 33)) } };
  const regs = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], o = topOption(S, 'a', 't', new Set(['b']), regs);
  assert.deepEqual([o.star, o.top, o.with.n, o.with.pts, o.without.n, o.without.pts, o.ids.length], ['B', true, 6, 20, 3, 30, 3]);
  assert.equal(topOption(S, 'a', 't', new Set(), regs), null);
  S.logs.b = S.logs.b.map(x => ({ ...x, id: x.id - 100 })); assert.equal(topOption(S, 'a', 't', new Set(['b']), regs), null);
  for (const n of [6, 7, 8]) assert.equal(tier(n, { option: o }).verdict, tier(n).verdict);
});
test('lesson: a Best Bet under is not allowed when a teammate is newly out', () => {
  const g = games(20, i => (i % 10 < 8 ? 14 : 20)), out = [{ id: '9', name: 'Star' }], f = o => evaluate(player({ games: g, guides: backed('under', 16.5), ...o }), 'PTS', mk(16.5, 155, -190));
  assert.equal(f({}).verdict, 'best'); const e = f({ newAbsence: out }); assert.notEqual(e.verdict, 'best'); assert.equal(e.lean, 'under');
});
test('loss review states what the box score shows', async () => {
  const { lossReview } = await import('../server/records.js');
  const row = (min, pts, fga) => ['1', 1, min, pts, 4, 5, 1, 4, 5, fga, 2, 2, 1, 0, 0, 0], h = { games: {} };
  for (let i = 1; i <= 10; i++) h.games['g' + i] = { date: `2026-12-0${i % 10}`.slice(0, 10), start: `2026-12-${String(i).padStart(2, '0')}`, teams: { a: { rows: [row(30, 20, 15)] } } };
  h.games.z = { date: '2026-12-25', start: '2026-12-25', teams: { a: { rows: [row(36, 32, 15)] } } };
  const w = lossReview({ id: '1', gameId: 'z', date: '2026-12-25', cat: 'PTS', side: 'under', line: 24.5, result: 32, warned: ['Star newly out'] }, h).join(' ');
  assert.match(w, /warning: Star newly out/); assert.match(w, /36 minutes, usually 30/); assert.match(w, /32 points, usually 20, on a normal 15 shots, so mostly hot shooting/);
  assert.equal(lossReview({ id: '1', gameId: 'none', date: '2026-12-25', cat: 'PTS', result: 1 }, h), null);
});

test('lesson: a streak that is cooling off is not a Best Bet by itself', () => {
  const p = elite(), e = evaluate(p, 'PTS', sure), O = e.side === 'over';
  assert.ok(e.bestChecks.some(c => c.label === 'Still hitting in the last 5' && c.ok));
  const cold = { ...p, games: p.games.map((g, i) => (i === 1 || i === 3 ? { ...g, pts: O ? 0 : 60 } : g)) }, c = evaluate(cold, 'PTS', sure);
  assert.equal(c.bestChecks.find(x => x.label === 'Still hitting in the last 5').ok, false); assert.notEqual(c.verdict, 'best');
  assert.notEqual(evaluate({ ...cold, guides: {} }, 'PTS', sure).verdict, 'best', 'never on our own analysis alone');
});

test('lesson: an over with dropping minutes is not a Best Bet', () => {
  const g = hits(8), f = o => evaluate(player({ games: g.map((x, i) => (i < 3 ? { ...x, ...o } : x)), guides: backed('over', 16.5) }), 'PTS', mk(16.5, -190, 155));
  assert.equal(f({}).verdict, 'best'); const e = f({ min: 27 }); assert.notEqual(e.verdict, 'best'); assert.equal(e.bestChecks.find(c => c.label === 'Minutes are not dropping').ok, false);
});
test('dropping minutes block even 9 of 10', () => {
  const e = evaluate(player({ games: hits(9).map((x, i) => (i < 3 ? { ...x, min: 27 } : x)), guides: backed('over', 16.5) }), 'PTS', mk(16.5, -190, 155));
  assert.equal(e.h10, 9); assert.notEqual(e.verdict, 'best');
});
test('3 of 5 counts when the 3 newest all hit, with or without a known change', () => {
  const g = games(20, i => (i === 3 || i === 4 ? 14 : 20)), last = o => evaluate(player({ games: g, guides: backed('over', 16.5), ...o }), 'PTS', mk(16.5)).bestChecks.find(c => c.label === 'Still hitting in the last 5');
  assert.equal(last({}).ok, true); assert.match(last({}).note, /3 newest all hit/); assert.equal(last({ games: games(20, i => (i === 1 || i === 3 ? 14 : 20)) }).ok, false, 'a miss among the 3 newest');
  assert.match(last({ absences: [{ id: '9', name: 'Star', ids: ['g0', 'g1', 'g2'] }] }).note, /since Star went out/);
});
test('7 of 10 can be Best only when something changed right before the 3 newest hits', () => {
  const f = (miss, m, o = {}) => evaluate(player({ games: games(20, i => (miss.includes(i) ? 14 : 19)), guides: backed('over', 16.5), ...o }), 'PTS', m), often = e => e.bestChecks.find(c => c.label === 'Hits often enough').ok, high = mk(16.5, -190, 155), mate = { absences: [{ id: '9', name: 'Star', ids: ['g0', 'g1', 'g2'] }] };
  assert.equal(f([3, 6, 8], high).h10, 7); assert.equal(f([3, 6, 8], high).verdict, 'strong', 'good odds alone are not enough');
  const c = f([3, 4, 8], high, mate); assert.equal(often(c), true); assert.equal(c.verdict, 'best'); assert.equal(often(f([1, 4, 8], high, mate)), false, 'one of the 3 newest missed'); assert.equal(often(f([3, 4, 8, 9], high, mate)), false, '6 of 10');
});

test('one Best Bet per player, a second only for 9 and 8 of 10, and locked picks come first', async () => {
  const { limitBest, stars } = await import('../shared/engine.js');
  const e = (cat, h10, chance) => ({ cat, h10, chance, verdict: 'best' }), run = (list, locked) => { const p = { props: Object.fromEntries(list.map(x => [x.cat, x])), locked }; limitBest(p); return list.filter(x => x.verdict === 'best').map(x => x.cat); };
  assert.deepEqual(run([e('PTS', 8, .55), e('3PM', 8, .6)]), ['3PM']);
  assert.deepEqual(run([e('3PM', 8, .6), e('PR', 9, .52), e('PRA', 9, .5), e('PA', 9, .48)]), ['3PM', 'PR']);
  assert.deepEqual(run([e('3PM', 8, .7)], { PTS: e('PTS', 8, .53) }), [], 'the locked pick is the one');
  const l = [{ ev: e('A', 8, .64) }, { ev: e('B', 9, .61) }, { ev: e('D', 8, .6) }]; assert.deepEqual([...stars(l)].map(x => x.ev.cat), ['A']); l[1].ev.chance = .63; assert.deepEqual([...stars(l)].map(x => x.ev.cat), ['A', 'B']); assert.equal(stars([]).size, 0);
});
test('no yellow warning when outside picks and our analysis agree, even with one small miss', () => {
  const e = evaluate(elite({ spread: 14 }), 'PTS', sure); assert.equal(e.checks.find(c => c.label === 'Blowout risk is manageable').ok, false); assert.equal(e.verdict, 'best'); assert.equal(e.warning, null);
});

test('a teammate out is fine only when the pick held up in 3+ games without them', () => {
  const run = (k, n, key = 'questionable') => { const p = elite(), O = evaluate(p, 'PTS', sure).side === 'over', g = p.games.map((x, i) => (i >= 12 && i < 12 + n ? { ...x, pts: (i - 12 < k) === O ? 22 : 14 } : x)); return evaluate({ ...p, games: g, [key]: [{ id: '9', name: 'Big Star', wo: g.slice(12, 12 + n).map(x => x.id) }] }, 'PTS', sure); };
  const good = run(4, 4); assert.equal(good.verdict, 'best'); assert.equal(good.warning, null); assert.ok(good.pros.some(x => /4 of 4 games without Star/.test(x)));
  assert.notEqual(run(2, 2).verdict, 'best', 'two games are too few'); assert.notEqual(run(1, 4).verdict, 'best'); assert.notEqual(run(1, 4, 'newAbsence').verdict, 'best');
});
test('low minutes block an over but not an under', () => {
  const low = (side, pts, m) => evaluate(player({ games: games(20, i => pts, 20), guides: backed(side, 16.5) }), 'PTS', m).checks.find(c => c.label === 'Enough playing time').ok;
  assert.equal(low('over', 20, mk(16.5, -130, 110)), false); assert.equal(low('under', 12, mk(16.5, 110, -130)), true);
});
test('a traded player is judged on the new team', () => {
  const p = elite(), O = evaluate(p, 'PTS', sure).side === 'over', on = (n, good) => evaluate({ ...p, games: p.games.map((x, i) => ({ ...x, team: i < n ? 't' : 'old', ...(i < n && !good ? { pts: O ? 0 : 60 } : {}) })) }, 'PTS', sure).bestChecks.find(c => c.label === 'Holds up with the new team');
  assert.equal(on(4, true).ok, true); assert.equal(on(4, false).ok, false); assert.equal(on(2, true).ok, false, 'two games is too few'); assert.equal(on(20, true).ok, true);
});

test('an outside projection counts for three hours after it was last listed, and a newer one replaces it', async () => {
  const { remember } = await import('../server/guides.js'), pages = {}, H = 36e5, x = (player, line) => ({ player, cat: 'PTS', line }), n = r => r.rows.map(y => y.player + y.line).sort().join();
  assert.equal(n(remember(pages, 'u', 'd1', [x('a', 1), x('b', 1)], 0)), 'a1,b1');
  assert.equal(n(remember(pages, 'u', 'd1', [x('b', 2)], H)), 'a1,b2', 'a is no longer listed but still counts'); assert.equal(n(remember(pages, 'u', 'd1', null, 2 * H)), 'a1,b2', 'a failed page');
  assert.equal(n(remember(pages, 'u', 'd1', [], 3.5 * H)), 'b2', 'a is too old now'); assert.equal(n(remember(pages, 'u', 'd2', null, 3.6 * H)), '', 'never from another day');
});

test('a check is due an hour and again 30 minutes before a game, and not in between', async () => {
  const { due } = await import('../server/alerts.js');
  const at = (built, now) => due({ today: 'x', builtAt: built, starts: ['2026-12-28T01:00Z'] }, 'x', Date.parse(now));
  assert.equal(at('2026-12-27T23:45:00Z', '2026-12-28T00:00:05Z'), true);
  assert.equal(at('2026-12-28T00:00:20Z', '2026-12-28T00:15:05Z'), false);
  assert.equal(at('2026-12-28T00:00:20Z', '2026-12-28T00:30:05Z'), true);
  assert.equal(at('2026-12-28T00:30:25Z', '2026-12-28T00:45:05Z'), false);
});

test('Strong picks on Home: ten, more only at 62%, frozen and graded once a game starts', async () => {
  const { trackStrong } = await import('../server/strong.js'), { save } = await import('../server/store.js');
  await save('strong', []);
  const T = Date.parse('2026-12-28T20:00Z'), game = (id, start, state = 'pre') => ({ id, start, state });
  const pick = (i, chance, gameId = 'b', line = 1.5) => ({ p: { id: String(i), name: 'P' + i, gameId, team: 'T', opp: { abbr: 'O' } }, ev: { cat: '3PM', side: 'over', line, price: -150, chance, h10: 8, n10: 10 } });
  const games = [game('a', '2026-12-28T21:00Z'), game('b', '2026-12-28T23:00Z')], run = (list, now, h = { games: {} }) => trackStrong({ date: '2026-12-28', games, list, history: h, now });
  const list = [...Array(12)].map((_, i) => pick(i, .60 - i / 100, i < 2 ? 'a' : 'b'));
  assert.equal((await run(list, T)).today.length, 10);
  assert.equal((await run([...Array(12)].map((_, i) => pick(i, .7 - i / 200)), T)).today.length, 12); // 11 and 12 are still 62% or better
  assert.equal((await run([...Array(20)].map((_, i) => pick(i, .7)), T)).today.length, 15);
  await run(list, T);
  const later = await run(list.slice(2).map(x => ({ ...x, ev: { ...x.ev, line: 2.5 } })), Date.parse('2026-12-28T21:30Z'));
  assert.equal(later.today.length, 10); assert.deepEqual(later.today.filter(x => x.begun).map(x => [x.id, x.line]), [['0', 1.5], ['1', 1.5]]); assert.equal(later.today.find(x => x.id === '5').line, 2.5);
  const done = await run([], Date.parse('2026-12-28T23:50Z'), { games: { a: { teams: { t: { rows: [['0', 0, 0, 0, 0, 0, 2]] } } } } });
  assert.deepEqual([done.won, done.lost, done.picks.find(x => x.id === '0').win, done.picks.find(x => x.id === '1').void], [1, 0, true, true]);
  await save('strong', []);
});

test('lesson from December 28: no Best Bet when our number is too far from the line', () => {
  const m = mk(16.5, -190, 155), f = v => evaluate(player({ games: games(20, () => v), guides: backed('over', 16.5) }), 'PTS', m), real = e => e.bestChecks.find(c => c.label === 'Our projection is realistic').ok;
  assert.equal(real(f(18)), true); assert.equal(f(18).verdict, 'best'); assert.equal(real(f(26)), false); assert.equal(f(26).verdict, 'strong');
});
