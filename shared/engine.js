// The BettorVision engine. Runs unchanged on the server, in the browser (custom lines) and in the backtest.
export const CATS = {
  PTS: { label: 'Points', short: 'PTS', parts: ['pts'] },
  REB: { label: 'Rebounds', short: 'REB', parts: ['reb'] },
  AST: { label: 'Assists', short: 'AST', parts: ['ast'] },
  '3PM': { label: 'Three-pointers made', short: '3PM', parts: ['tpm'] },
  PA: { label: 'Points + Assists', short: 'P+A', parts: ['pts', 'ast'] },
  PR: { label: 'Points + Rebounds', short: 'P+R', parts: ['pts', 'reb'] },
  RA: { label: 'Rebounds + Assists', short: 'R+A', parts: ['reb', 'ast'] },
  PRA: { label: 'Points + Rebounds + Assists', short: 'PRA', parts: ['pts', 'reb', 'ast'] },
};
// Steals and blocks have posted lines but were never part of the tested ratings, so they are shown and never rated.
export const LINES = { ...CATS, STL: { label: 'Steals', short: 'STL', parts: ['stl'] }, BLK: { label: 'Blocks', short: 'BLK', parts: ['blk'] } };
export const PART = { pts: 'points', reb: 'rebounds', ast: 'assists', tpm: 'threes' };
export const VERDICT = { best: 'Best Bet', strong: 'Strong', consider: 'Lean', avoid: 'Avoid', none: 'No play' };

export const stat = (g, cat) => LINES[cat].parts.reduce((s, p) => s + g[p], 0);
// How one result did against a line: hit, miss or push.
export const grade = (v, line, side) => v === line ? 'push' : (v > line) === (side === 'over') ? 'hit' : 'miss';
export const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
export const sd = a => { const m = avg(a); return a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)) : 0; };
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const implied = p => (p > 0 ? 100 / (p + 100) : -p / (-p + 100));
export const decimal = p => (p > 0 ? 1 + p / 100 : 1 + 100 / -p);

// P(X > line) for a count with this mean and variance (negative binomial, or Poisson when not over-dispersed).
export function pOver(mean, variance, line) {
  if (mean <= 0) return 0;
  const k = Math.floor(line); let p, sum;
  if (variance > mean * 1.02) {
    const r = mean * mean / (variance - mean), q = r / (r + mean);
    p = Math.exp(r * Math.log(q)); sum = p;
    for (let i = 1; i <= k; i++) { p *= (i - 1 + r) / i * (1 - q); sum += p; }
  } else { p = Math.exp(-mean); sum = p; for (let i = 1; i <= k; i++) { p *= mean / i; sum += p; } }
  return clamp(1 - sum, 0, 1);
}

// Where an outside guide stands on this side of this exact line: 1 agrees, -1 disagrees, 0 says nothing about it.
// A model is compared with the line itself. A pick only counts at its own line or an easier one.
export function stance(guide, side, line) {
  if (!side) return 0;
  let s = guide.side;
  if (guide.kind === 'model') { if (Math.abs(guide.proj - line) < line * .03) return 0; s = guide.proj > line ? 'over' : 'under'; }
  else if (s === 'over' ? line > guide.line : line < guide.line) return 0;
  return s === side ? 1 : -1;
}

// Each outside source counts once, however many times it covers the prop.
export function consensus(l, side, line) {
  const by = new Map(); for (const x of l ?? []) { const s = stance(x, side, line), k = x.source ?? x.who; by.set(k, (by.get(k) ?? 0) + s); }
  const v = [...by.values()]; return { yes: v.filter(x => x > 0).length, no: v.filter(x => x < 0).length };
}

// p: player context from server/context.js. p.games is every game this season, newest first.
export function project(p, cat) {
  const g = p.games, l5 = g.slice(0, 5), l10 = g.slice(0, 10);
  if (g.length < 5) return null;
  let min = .5 * avg(l5.map(x => x.min)) + .5 * avg(g.map(x => x.min));
  if (p.boost?.games >= 3) min += clamp(p.boost.min * .5, -4, 4);
  const rate = (k, a) => a.reduce((s, x) => s + x[k], 0) / Math.max(1, a.reduce((s, x) => s + x.min, 0));
  const parts = {};
  // Two extra factors that held up when tested on past games (see README): scoring history against this opponent, and a regular teammate
  // newly out when there are too few games without them to measure the effect directly.
  const out = p.newAbsence?.length && !(p.boost?.games >= 3) ? (p.newAbsence.length > 1 ? .2 : .12) : 0;
  for (const k of CATS[cat].parts) {
    const opp = 1 + .6 * clamp((p.opp?.allow?.[k] ?? 1) - 1, -.2, .2);
    const pace = 1 + clamp((p.opp?.pace ?? 1) - 1, -.05, .05);
    parts[k] = min * (.7 * rate(k, g) + .3 * rate(k, l10)) * opp * pace;
    const own = k === 'pts' && p.versus ? .25 * p.versus.z[0] / (p.versus.n + 15) : 0;
    parts[k] = Math.max(0, parts[k] + (own + (k === 'pts' || k === 'ast' ? out : 0)) * sd(g.map(x => x[k])));
  }
  const mean = Object.values(parts).reduce((a, b) => a + b, 0);
  const s = sd(g.map(x => stat(x, cat)));
  return { mean, parts, min, variance: Math.max(s * s, mean * .9) };
}

// Ratings start from the last 10 games (or games with tonight's lineup), then every other criterion counterchecks them.
// These cut-offs were set before looking at any results. Do not tune them to improve the replay.
export const RULES = { minGames: 10, minMinutes: 24, hitSeason: .5, blowout: 11.5, maxDrift: 5, strong: 7, best: 8, bestLast5: 4, minTrend: .92, bestChance: .52, bookChance: .58, softChance: .55, bestLineup: 8, lean: 6, goodD: 8, badD: 23 };
export const passes = v => v === 'best' || v === 'strong'; // rated Strong or better

const logit = p => Math.log(clamp(p, .02, .98) / (1 - clamp(p, .02, .98)));
const ORDER = { best: 0, strong: 1, consider: 2, avoid: 3, none: 4 };
export const byRating = (a, b) => ORDER[a.ev.verdict] - ORDER[b.ev.verdict] || (b.ev.chance ?? 0) - (a.ev.chance ?? 0);
// One prop per player, their top-rated one. Extra ones are kept only when they are Best Bets too. Takes and returns [{p, ev}], best first.
export function onePer(list) {
  const seen = new Map();
  return [...list].sort(byRating).filter(x => { const n = seen.get(x.p.id) ?? 0; seen.set(x.p.id, n + 1); return !n || x.ev.verdict === 'best'; });
}
// One Best Bet per player, his likeliest. A second stays only when one of the two hit 9 or 10 of the last 10 and the other at least 8; the rest become Strong.
// Picks already locked for the day count first and are never changed.
export function limitBest(p) {
  const kept = Object.values(p.locked ?? {}), pair = (a, b) => Math.max(a.h10, b.h10) >= 9 && Math.min(a.h10, b.h10) >= 8;
  for (const e of Object.values(p.props).filter(e => e.verdict === 'best' && !p.locked?.[e.cat]).sort((a, b) => (b.chance ?? 0) - (a.chance ?? 0))) {
    if (!kept.length || (kept.length === 1 && pair(kept[0], e))) kept.push(e); else e.verdict = 'strong';
  }
}
// Stars go to the likeliest Best Bet of the day, and to any that hit 9 or 10 of 10 with at least a 58% chance. On 43 past nights those hit 72% and 65%.
export function stars(list) {
  const best = list.filter(x => x.ev.verdict === 'best' && x.ev.chance != null), top = Math.max(...best.map(x => x.ev.chance));
  return new Set(best.filter(x => x.ev.chance === top || (x.ev.h10 >= 9 && x.ev.chance >= .58)));
}
// Chance of going over a line. It starts from the sportsbook's own odds (moved to this line if the user changed it), then our projection and any
// new-team record nudge it. The weights were fitted on games to December 5 and checked on later ones: picks called 60-65% hit 63%.
export function chanceOver(p, cat, line, base, pr = project(p, cat)) {
  const own = pOver(pr.mean, pr.variance, line); let fair = null;
  if (base?.over != null && base.under != null) {
    const io = implied(base.over), iu = implied(base.under); fair = io / (io + iu);
    if (line !== base.line) { let lo = .05, hi = 90; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (pOver(m, Math.max(pr.variance, m * .9), base.line) < fair) lo = m; else hi = m; } fair = pOver(lo, Math.max(pr.variance, lo * .9), line); }
  }
  if (fair == null) return clamp(.5 + .35 * (own - .5), .03, .97); // no odds at all: our own number, heavily toned down
  const now = p.games.filter(g => g.team && g.team === p.teamId), moved = now.length >= 4 && now.length < p.games.length;
  const z = 1.085 * logit(fair) + .06 * clamp(logit(own) - logit(fair), -2, 2) + (moved ? .6 * (avg(now.map(g => +(stat(g, cat) > line))) - fair) : 0);
  return clamp(1 / (1 + Math.exp(-z)), .03, .97);
}

// market: {line, over, under} — prices are optional (a line typed in by the user has none).
export function evaluate(p, cat, market, rules = RULES) {
  const pr = project(p, cat), g = p.games, l10 = g.slice(0, 10), line = market?.line;
  const none = why => ({ cat, verdict: 'none', side: null, headline: why, pros: [], cons: [], checks: [], proj: pr?.mean ?? null });
  if (line == null) return none('No verified line has been published for this prop.');
  if (!pr) return none(`Only ${g.length} games played this season, which is too few to judge.`);

  const priced = market.over != null && market.under != null, base = priced ? market : p.markets?.[cat];
  const pO = chanceOver(p, cat, line, base, pr);
  // Recent form for each side. A lineup sample replaces it only when tonight's lineup is not what the last 10 were played with.
  const same = p.lineup ? g.filter(x => p.lineup.ids.includes(x.id)) : [], differs = same.length >= 4 && l10.some(x => !p.lineup.ids.includes(x.id));
  const count = (a, s) => a.filter(x => (s === 'over' ? stat(x, cat) > line : stat(x, cat) < line)).length;
  const form = s => {
    const h = count(l10, s), n = same.length, k = count(same, s), r = k / n, need = x => h >= x && l10.length >= rules.minGames;
    // The exception to the last 10: the hit rate must be clearly better (30 points) with tonight's lineup than without it.
    const rest = g.filter(x => !same.includes(x)), clear = rest.length >= 4 && r - count(rest, s) / rest.length >= .3;
    const own = need(rules.best) ? 3 : need(rules.strong) ? 2 : need(rules.lean) ? 1 : 0, line_ = !differs ? 0 : r >= .8 && n >= rules.bestLineup ? 3 : r >= .7 ? 2 : r >= .6 ? 1 : 0;
    return { h, k, n, lift: line_ > own && clear, bad: differs && r < .5, tier: Math.max(own, clear ? line_ : 0) - (differs && r < .5 ? 1 : 0) };
  };
  const fO = form('over'), fU = form('under'), side = fO.tier !== fU.tier ? (fO.tier > fU.tier ? 'over' : 'under') : pO >= .5 ? 'over' : 'under';
  const O = side === 'over', F = O ? fO : fU, chance = O ? pO : 1 - pO, edge = chance - .5;
  const { yes, no } = consensus(p.guides?.[cat], side, line);
  const price = priced ? (O ? market.over : market.under) : null;
  const hit = a => a.filter(x => (O ? stat(x, cat) > line : stat(x, cat) < line)).length;
  const h10 = hit(l10), h5 = hit(l10.slice(0, 5)), hs = hit(g), // After a trade, minutes and results are judged on the new team once there are three games.
    now = g.filter(x => !x.team || x.team === p.teamId), traded = now.length < g.length && l10.some(x => x.team && x.team !== p.teamId), mins = (traded && now.length >= 3 ? now.slice(0, 10) : l10).map(x => x.min), am = avg(mins);
  const gap = (pr.mean - line) / line * (O ? 1 : -1);
  const parts = CATS[cat].parts, allow = avg(parts.map(k => p.opp?.allow?.[k] ?? 1)), help = O ? allow - 1 : 1 - allow;
  const f1 = x => x.toFixed(1), dir = O ? 'over' : 'under', name = p.name.split(' ').slice(1).join(' ') || p.name;

  const drift = avg(g.slice(0, 5).map(x => x.min)) - avg(g.map(x => x.min)), against = (O ? -drift : drift) >= rules.maxDrift;
  const who = p.lineup ? [p.lineup.out.length ? `${p.lineup.out.join(' and ')} out` : null, p.lineup.in.length ? `${p.lineup.in.join(' and ')} in` : null].filter(Boolean).join(', ') : '';
  const of = p.opp?.form, scoring = parts.some(k => k !== 'reb'), hot = of && (of.w >= 7 || of.streak >= 4);
  const oppBad = !of || !scoring ? false : O ? of.rank <= rules.goodD || (hot && of.rank <= 15) : of.rank >= rules.badD;
  const record = of ? `${p.opp.abbr} won ${of.w} of the last ${of.n}${Math.abs(of.streak) >= 3 ? ` (${Math.abs(of.streak)} ${of.streak > 0 ? 'wins' : 'losses'} in a row)` : ''} with the No. ${of.rank} defense in that stretch` : 'No recent results for the opponent';
  // The user's exception to the last-5 rule: 3 of 5 is fine when the 3 newest all hit and something changed right before them,
  // either a teammate who is out tonight went out or the minutes moved this side's way. Too rare to test (a handful of cases in 43 nights).
  const a3 = g.slice(0, 3), b3 = g.slice(3, 8), fresh = h5 === 3 && hit(a3) === 3 && b3.length >= 3, moved = (avg(a3.map(x => x.min)) - avg(b3.map(x => x.min))) * (O ? 1 : -1);
  // The user's rule, checked on 43 nights: 7 of 10 is enough when the 3 newest games all hit and the sportsbook gives it 58%+ (41 of 58 hit), or something changed for him.
  const last3hit = hit(a3) === 3, io = implied(base?.over), iu = implied(base?.under), book = base?.over != null && base?.under != null && line === base.line ? (O ? io : iu) / (io + iu) : null;
  const since = !fresh ? null : (p.absences ?? []).find(x => a3.every(q => x.ids?.includes(q.id)) && b3.slice(0, 3).filter(q => !x.ids?.includes(q.id)).length >= 2)?.name;
  const change = since ? `All 3 newest games hit, since ${since} went out` : fresh && moved >= 4 ? `All 3 newest games hit, with ${f1(moved)} ${O ? 'more' : 'fewer'} minutes a game` : null;
  // How this side did in games without a teammate who is newly out or may sit.
  const without = m => { const l = g.filter(x => m.wo?.includes(x.id)); return { name: m.name.split(' ').slice(1).join(' ') || m.name, n: l.length, k: hit(l) }; };
  const gone = (p.newAbsence ?? []).map(without), doubt = (p.questionable ?? []).map(without), weak = [...gone, ...doubt].find(x => x.n >= 3 && x.k / x.n < .5), proven = x => x.n >= 3 && x.k / x.n >= .7;
  const nt = hit(now), settled = !traded || (now.length >= 3 && nt / now.length >= .5);
  const last3 = avg(mins.slice(0, 3)), falling = O && last3 < rules.minTrend * am;
  const checks = [
    ['Hit rate', F.tier >= 2, `${O ? 'Over' : 'Under'} in ${F.h} of the last ${l10.length}`],
    // Low minutes only hurt an over (46% on past nights; unders hit 64%). Minutes that vary for no clear reason did not hurt either.
    ['Enough playing time', (!O || am >= rules.minMinutes) && !against, against ? `Minutes are ${drift > 0 ? 'up' : 'down'} ${f1(Math.abs(drift))} over the last 5 games, which works against the ${dir}` : `${f1(am)} minutes a game, varying by about ${f1(sd(mins))}`],
    ['Same lineup as tonight', !F.bad, differs ? `${O ? 'Over' : 'Under'} in ${F.k} of ${F.n} with ${who}` : 'The last 10 already match, or there are too few games to tell'],
    ['Outside picks', yes >= no, yes + no ? `${yes} agree, ${no} disagree` : 'No outside pick on this prop'],
    ['Season form agrees', F.lift || hs / g.length >= rules.hitSeason, `${O ? 'Over' : 'Under'} in ${hs} of ${g.length} this season`],
    ['Matchup is not against it', help > -.05, `${p.opp?.abbr ?? 'Opponent'} allows ${Math.abs((allow - 1) * 100).toFixed(0)}% ${allow >= 1 ? 'more' : 'less'} than average to this position`],
    ['Opponent form', !oppBad, record],
    ['Blowout risk is manageable', !(O && Math.abs(p.spread ?? 0) >= rules.blowout), p.spread == null ? 'No spread available' : `Spread is ${Math.abs(p.spread)}`],
    ['Our projection agrees', gap > 0, `Projected ${f1(pr.mean)} against a line of ${line}`],
    ['Sportsbook odds', chance >= .5, `${Math.round(chance * 100)}% chance, mostly from the odds`],
    ['Health and lineup are clear', !p.injury && !p.returning && !(p.newAbsence?.length && !O && !F.lift), // a teammate out usually lifts the others, so it only works against an under
      p.injury ? `Listed as ${p.injury.status}` : p.returning ? 'Recently back after missing games' : p.newAbsence?.length ? `${p.newAbsence.map(x => x.name).join(', ')} newly out, which usually means more work` : 'Not on the injury report'],
  ].map(([label, ok, note]) => ({ label, ok, note }));
  const ok = l => checks.find(c => c.label === l).ok, failed = checks.filter(c => !c.ok && c.label !== 'Hit rate').length;
  const seven = l10.length >= rules.minGames && h10 === 7 && last3hit && (!!change || book >= rules.bookChance);
  const bestChecks = [
    ['Hits often enough', F.tier === 3 || seven, F.lift ? `${F.k} of ${F.n} with ${who}` : `${F.h} of the last ${l10.length}${seven && F.tier < 3 ? `, allowed: the 3 newest hit and ${change ? 'something changed' : `the odds give it ${Math.round(book * 100)}%`}` : ''}`],
    // Learned from the December 26 misses and checked on 43 nights: streaks that hit in 3 or fewer of the last 5 won 47%, the rest 54%.
    ['Still hitting in the last 5', F.lift || !!change || h5 >= Math.min(rules.bestLast5, l10.length) || (h5 === 3 && last3hit), F.lift ? 'Judged on games with the same lineup as tonight' : change ?? `${h5} of the last 5${h5 === 3 && last3hit ? ', and the 3 newest all hit' : ''}`],
    // Also from December 26: players whose last 3 games were already under 92% of their usual minutes had a big minutes drop 21% of the time (12% overall), and their overs hit 44% (55% otherwise).
    ['Minutes are not dropping', !falling, `${f1(last3)} minutes over the last 3 games, ${f1(am)} over the last ${l10.length}`],
    // On 43 nights: 8 of 10 with a chance under 52% hit 49%, but 9 or 10 of 10 still hit 61% there, so a streak that strong is exempt (the user's idea).
    ['Better than a coin flip', chance >= rules.bestChance || h10 >= 9, chance >= rules.bestChance ? `${Math.round(chance * 100)}% chance` : `${Math.round(chance * 100)}% chance${h10 >= 9 ? `, allowed because it hit ${h10} of the last ${l10.length}` : ''}`],
    ['Passes nearly every check', failed <= 1, failed ? `${failed} missed, 1 allowed` : 'All passed'],
    ['Our projection agrees', gap > 0, checks.find(c => c.label === 'Our projection agrees').note],
    // Learned from the December 25 misses and checked on the season: unders that hit 8+ of 10 won 50% with a teammate newly out, 56% without.
    ['Healthy and settled', !p.injury && !p.returning && !(p.newAbsence?.length && !O && !F.lift), ok('Health and lineup are clear') ? 'No concerns' : checks.at(-1).note],
    ['Enough playing time', ok('Enough playing time'), checks[1].note],
    ['Holds up without a missing teammate', !weak, weak ? `${O ? 'Over' : 'Under'} in only ${weak.k} of ${weak.n} without ${weak.name}` : [...gone, ...doubt].filter(x => x.n).map(x => `${x.k} of ${x.n} without ${x.name}`).join(', ') || 'Nothing to check'],
    ['Holds up with the new team', settled, traded ? `${O ? 'Over' : 'Under'} in ${nt} of ${now.length} since the trade` : 'No recent trade'],
    ['No teammate in doubt', !p.questionable?.length, p.questionable?.length ? `${p.questionable.map(x => x.name).join(', ')} not certain to play` : 'No regular teammate is listed as uncertain'],
  ].map(([label, ok, note]) => ({ label, ok, note }));
  // A lineup pick rests on fewer games, so it may miss only one check.
  let level = F.tier >= 2 ? (failed <= (F.lift ? 1 : 2) ? 2 : failed <= 3 ? 1 : 0) : F.tier === 1 && failed <= 2 ? 1 : 0;
  // Outside picks like it but our analysis does not: allowed when only one Best check fails and it has a 55%+ chance or hit 9 or 10 of 10 (such picks hit about 60% on past nights).
  // An under with a teammate newly out needs both (53% otherwise). Fewer than 8 of 10, injuries, dropping minutes and coin flips are never allowed.
  const missedBest = bestChecks.filter(c => !c.ok).map(c => c.label), soft = missedBest[0], likely = chance >= rules.softChance, nine = h10 >= 9;
  const forgiven = missedBest.length === 1 && !p.injury && !p.returning && yes > no && (soft === 'Healthy and settled' ? likely && nine : ['No teammate in doubt', 'Our projection agrees', 'Passes nearly every check', 'Still hitting in the last 5'].includes(soft) && (likely || nine));
  if (no > yes) level = Math.min(level, 1);
  if (!missedBest.length || forgiven) level = 3; // our own analysis can stand alone, and is labelled when it does
  if (p.injury) level = Math.min(level, 1);
  let verdict = ['none', 'consider', 'strong', 'best'][level];
  // "Avoid" is for traps: the recent record looks tempting but the numbers underneath do not support it.
  const over10 = l10.filter(x => stat(x, cat) > line).length, tempt = over10 >= 7 ? 'over' : l10.length - over10 >= 7 ? 'under' : null;
  let trap = null;
  if (verdict === 'none' && tempt) { verdict = 'avoid'; trap = tempt; }

  const pros = [], cons = [];
  if (F.lift) pros.push(`${name} went ${dir} in ${F.k} of ${F.n} games with ${who}, the same as tonight.`);
  for (const x of [...gone, ...doubt]) if (x.n >= 3) (x.k / x.n >= .7 ? pros : x.k / x.n < .5 ? cons : []).push(`${name} went ${dir} in ${x.k} of ${x.n} games without ${x.name}.`);
  if (gap > .03) pros.push(`BettorVision projects ${f1(pr.mean)}, ${O ? 'above' : 'below'} the ${line} line.`);
  if (h10 >= 6) pros.push(`${name} went ${dir} in ${h10} of the last ${l10.length} games.`);
  if (checks[1].ok && am >= rules.minMinutes && sd(mins) / am <= .24) pros.push(`Playing time is steady at ${f1(am)} minutes a game.`);
  if (help >= .03) pros.push(`${p.opp.abbr} allows ${Math.abs((allow - 1) * 100).toFixed(0)}% ${allow > 1 ? 'more' : 'fewer'} ${parts.map(k => PART[k]).join(' and ')} than average to ${p.posName}.`);
  const m5 = avg(g.slice(0, 5).map(x => x.min)), ms = avg(g.map(x => x.min));
  if (Math.abs(m5 - ms) >= 2.5) ((m5 > ms) === O ? pros : cons).push(`Minutes are ${m5 > ms ? 'up' : 'down'} lately: ${f1(m5)} over the last 5 against ${f1(ms)} for the season.`);
  if (falling) cons.push(`Minutes are dropping: ${f1(last3)} over the last 3 games against ${f1(am)} over the last ${l10.length}.`);
  if (p.injury) cons.push(`${name} is on the injury report (${p.injury.status}).`);
  if (p.returning) cons.push(`${name} recently returned after missing games, so minutes could be limited.`);
  if (p.newAbsence?.length) (O ? pros : cons).push(`${p.newAbsence.map(x => x.name).join(' and ')} ${p.newAbsence.length > 1 ? 'are' : 'is'} newly out, which usually lifts teammates' numbers.`);
  if (p.questionable?.length) cons.push(`${p.questionable.map(x => x.name).join(' and ')} (teammate) ${p.questionable.length > 1 ? 'are' : 'is'} not certain to play, which could change this role.`);
  if (!checks[1].ok && !against) cons.push(`Low playing time: ${f1(am)} minutes a game.`);
  if (help <= -.03) cons.push(`${p.opp?.abbr} is a tougher matchup, allowing ${Math.abs((allow - 1) * 100).toFixed(0)}% ${allow > 1 ? 'more' : 'fewer'} than average to ${p.posName}.`);
  if (p.role && !O && parts.includes('pts')) cons.push(`${name} has a bigger role lately: ${f1(p.role.shots[1])} shots a game over the last 5, up from ${f1(p.role.shots[0])}.`);
  if (F.bad) cons.unshift(`Only ${F.k} of ${F.n} with tonight's lineup (${who}).`);
  if (of && scoring) { if (oppBad) cons.push(`${record}.`); else if (O ? of.rank >= rules.badD : of.rank <= rules.goodD) pros.push(`${record}.`); }
  if (!ok('Blowout risk is manageable')) cons.push(`A ${Math.abs(p.spread)}-point spread means starters could sit late.`);
  if (h10 < 6) cons.push(`The last 10 alone do not back it up: ${h10} of ${l10.length}.`);
  if (gap < 0) cons.push(`Our own projection (${f1(pr.mean)}) falls on the other side of the line.`);
  if (CATS[cat].parts.length > 1) {
    const shares = Object.entries(pr.parts).sort((a, b) => b[1] - a[1]);
    cons.push(`This is a combo: ${PART[shares[0][0]]} make up ${Math.round(shares[0][1] / pr.mean * 100)}% of the projection, so a quiet night there usually sinks it.`);
  }
  const worst = l10.map(x => stat(x, cat)); const miss = O ? Math.min(...worst) : Math.max(...worst);
  if (O ? miss < line : miss > line) cons.push(`The ${O ? 'lowest' : 'highest'} recent result was ${miss}, which would have missed.`);

  if (yes) pros.splice(1, 0, `${yes} of ${yes + no} outside ${yes + no > 1 ? 'opinions agree' : 'opinion agrees'} with the ${dir}.`);
  if (no) cons.unshift(`${no} of ${yes + no} outside ${yes + no > 1 ? 'opinions prefer' : 'opinion prefers'} the ${O ? 'under' : 'over'}.`);

  // Yellow warning on a Best Bet, in two cases only: our analysis stands alone, or outside picks like it and we do not (with the reason it might miss).
  // No warning once the pick has held up in at least 3 games without that teammate (70% or better).
  const open_ = (l, word) => { const x = l.find(x => !proven(x)); return x ? `${x.name} ${word}: ${x.n ? `${x.k} of ${x.n} without` : 'no games without yet'}` : null; }, aiOnly = !yes || no > yes;
  const spot = { 'Enough playing time': 'Low minutes', 'Same lineup as tonight': 'Worse with this lineup', 'Outside picks': 'Outside picks disagree', 'Season form agrees': 'Weaker over the season', 'Matchup is not against it': 'Tough matchup',
    'Opponent form': `${p.opp?.abbr} defending ${O ? 'well' : 'badly'}`, 'Blowout risk is manageable': 'Possible blowout', 'Our projection agrees': `We project ${f1(pr.mean)}`, 'Sportsbook odds': 'Odds are against it', 'Health and lineup are clear': 'Lineup just changed' };
  const warning = verdict !== 'best' ? null : aiOnly ? 'AI analysis only' : !forgiven ? null
    : soft === 'No teammate in doubt' ? open_(doubt, 'might not play') : soft === 'Healthy and settled' ? open_(gone, 'out') : soft === 'Still hitting in the last 5' ? `Only ${h5} of the last 5`
    : spot[checks.find(c => !c.ok && c.label !== 'Hit rate')?.label] ?? 'Mixed signs';

  const lead_ = F.lift ? `${F.k} of ${F.n} with ${who}` : `${F.h} of the last ${l10.length}`, missed = checks.filter(c => !c.ok && c.label !== 'Hit rate').map(c => c.label.toLowerCase());
  const headline = verdict === 'avoid' ? `The ${trap} hit in ${trap === 'over' ? over10 : l10.length - over10} of the last ${l10.length}, but it fails on ${p.injury ? 'health' : missed.slice(0, 3).join(', ')}.`
    : verdict === 'none' ? (F.tier ? `${lead_} for the ${dir}, but too many other checks fail.` : 'Neither side has hit often enough lately.')
    : `${O ? 'Over' : 'Under'} in ${lead_}. ${missed.length ? `Watch: ${missed.slice(0, 2).join(', ')}.` : 'Every check passed.'}`;
  return { cat, line, side: verdict === 'none' ? null : verdict === 'avoid' ? trap : side, lean: side, verdict, headline, pros, cons, checks, bestChecks, aiOnly, warning,
    proj: pr.mean, projMin: pr.min, parts: pr.parts, h10, n10: l10.length, failed, lineup: differs ? { h: F.k, n: F.n, who, lift: F.lift } : null, over10, hs, ns: g.length, price, edge, chance, priced };
}

// Correlation of two players' results across the games they both played, matched by game id.
export function correlation(a, catA, b, catB) {
  const m = new Map(b.games.map(g => [g.id, stat(g, catB)])), x = [], y = [];
  for (const g of a.games) if (m.has(g.id)) { x.push(stat(g, catA)); y.push(m.get(g.id)); }
  if (x.length < 8) return { n: x.length, r: null };
  const mx = avg(x), my = avg(y), s = sd(x) * sd(y);
  return { n: x.length, r: s ? x.reduce((t, v, i) => t + (v - mx) * (y[i] - my), 0) / (x.length - 1) / s : 0 };
}

// legs: [{p, ev}] — assesses how selections fit together. Never claims independence it cannot show.
export function assess(legs) {
  const notes = [], n = legs.length; let level = 2;
  const drop = l => { level = Math.min(level, l); };
  const weak = legs.filter(l => !passes(l.ev.verdict));
  if (weak.some(l => l.ev.verdict === 'avoid' || l.ev.verdict === 'none')) { drop(0); notes.push({ t: 'bad', s: `${weak.filter(l => l.ev.verdict === 'avoid' || l.ev.verdict === 'none').map(l => l.p.name).join(' and ')} would not qualify alone, and adding legs does not fix that.` }); }
  else if (weak.length) { drop(1); notes.push({ t: 'warn', s: `${weak.map(l => l.p.name).join(' and ')} is rated Lean, not Strong.` }); }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = legs[i], b = legs[j], an = a.p.name, bn = b.p.name;
    if (a.p.id === b.p.id) { drop(0); notes.push({ t: 'bad', s: `Both legs rely on ${an}. If their minutes drop, both fail together.` }); continue; }
    if (a.p.gameId !== b.p.gameId) { notes.push({ t: 'ok', s: `${an} and ${bn} play in different games, so they share no game script. That does not make either one safer.` }); continue; }
    drop(1);
    if (a.p.teamId === b.p.teamId) {
      const c = correlation(a.p, a.ev.cat, b.p, b.ev.cat), same = a.ev.side === b.ev.side;
      if (c.r == null) notes.push({ t: 'warn', s: `${an} and ${bn} are teammates with only ${c.n} shared games, so we cannot tell how they affect each other.` });
      else {
        const eff = same ? c.r : -c.r;
        if (eff < -.2) drop(0);
        notes.push({ t: eff < -.2 ? 'bad' : 'warn', s: `${an} and ${bn} are teammates. In ${c.n} shared games these results ${eff > .2 ? 'tended to land together' : eff < -.2 ? 'tended to work against each other' : 'showed no clear link'} (correlation ${c.r.toFixed(2)}).` });
      }
    } else notes.push({ t: 'warn', s: `${an} and ${bn} are opponents in the same game, so pace and a blowout would affect both.` });
    if (a.p.newAbsence?.some(x => b.p.newAbsence?.some(y => y.id === x.id))) { drop(0); notes.push({ t: 'bad', s: 'Both legs depend on the same new injury.' }); }
  }
  if (n >= 3) { notes.push({ t: 'warn', s: 'Three legs or more: one miss loses everything, and the sportsbook margin is paid on every leg.' }); if (n > 3) drop(0); }
  const priced = legs.every(l => l.ev.price != null);
  const dec = priced ? legs.reduce((x, l) => x * decimal(l.ev.price), 1) : null;
  return { verdict: ['not', 'consider', 'qualified'][level], label: ['Not recommended', 'Some risk', 'Good fit'][level], notes, breakEven: dec ? 1 / dec : null };
}

// One prop as the user picked it. Our rating is for the side we lean to, so the other side is rated down: Avoid when it goes against a Strong or Best pick.
export function takeSide(ev, side, market) {
  const lean = ev.lean ?? ev.side ?? 'over', want = side ?? ev.side ?? lean, price = market?.[want] ?? (want === lean ? ev.price : null) ?? null, chance = ev.chance == null ? null : want === lean ? ev.chance : 1 - ev.chance;
  const verdict = ev.verdict === 'avoid' ? (want === ev.side ? 'avoid' : 'none') : want === lean ? ev.verdict : passes(ev.verdict) ? 'avoid' : 'none';
  return { ...ev, side: want, price, chance, verdict };
}
// The user's own parlay: Strong, Good, Consider, Bad or Avoid. It starts at Strong and each problem caps it.
export const SCALE = ['avoid', 'bad', 'consider', 'good', 'strong'];
export function rateParlay(legs) {
  if (legs.length < 2) return null;
  let at = 4; const why = [], cap = (to, t, s) => { at = Math.min(at, SCALE.indexOf(to)); why.push({ t, s }); }, name = l => l.p.name, list = l => [...new Set(l.map(name))].join(', ').replace(/, ([^,]*)$/, ' and $1');
  const of = v => legs.filter(l => v.includes(l.ev.verdict)), avoid = of(['avoid']), none = of(['none']), leans = of(['consider']), good = of(['best', 'strong']);
  const out = legs.filter(l => /out|doubt/i.test(l.p.injury?.status ?? '')), sick = legs.filter(l => l.p.injury && !out.includes(l));
  if (out.length) cap('avoid', 'bad', `${list(out)} may not play (${out[0].p.injury.status}).`);
  if (avoid.length) cap('avoid', 'bad', `${list(avoid)}: our numbers point the other way.`);
  if (none.length) cap('bad', 'bad', `${list(none)}: we found no good reason for this pick.`);
  if (sick.length) cap('bad', 'bad', `${list(sick)} ${sick.length > 1 ? 'are' : 'is'} on the injury report.`);
  if (leans.length > 1) cap('consider', 'warn', `${list(leans)} are only Leans.`); else if (leans.length) cap('good', 'warn', `${list(leans)} is only a Lean.`);
  if (legs.length > 5) cap('avoid', 'bad', `${legs.length} legs is too many. One miss loses it all.`); else if (legs.length > 3) cap('bad', 'bad', `${legs.length} legs is a long shot. One miss loses it all.`);
  const fit = assess(legs.map(l => ({ ...l, ev: { ...l.ev, verdict: 'strong' } }))), clash = fit.notes.filter(n => n.t === 'bad'), shared = fit.notes.filter(n => n.t === 'warn' && !/^Three legs/.test(n.s));
  for (const n of clash) cap('bad', 'bad', n.s);
  for (const n of shared) cap('good', 'warn', n.s);
  if (good.length) why.unshift({ t: 'ok', s: `${list(good)}: rated Strong or better.` });
  if (!clash.length && !shared.length) why.push({ t: 'ok', s: 'Every pick is from a different game.' });
  return { level: SCALE[at], why, breakEven: fit.breakEven };
}
