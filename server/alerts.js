// Decides what to post to Slack. First post of the day (from 3 hours before the first game): every Best Bet.
// After that only new ones, ones pulled for injury, and one results post when all are final.
const WORD = { PTS: 'points', REB: 'rebounds', AST: 'assists', '3PM': 'threes', PA: 'points + assists', PR: 'points + rebounds', RA: 'rebounds + assists', PRA: 'points + rebounds + assists' };
const LEAD = 185 * 60e3;
export const outcome = x => (x.void ? 'void' : x.win == null ? 'open' : x.win ? 'hit' : 'miss');
const key = x => `${x.id}|${x.cat}|${x.side}`, safe = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const day = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
export function pickLine(x) {
  const s = outcome(x), mark = { hit: '✅ ', miss: '❌ ', void: '➖ ' }[s] ?? '', got = s === 'void' ? ' (void)' : s === 'open' ? '' : ` (got ${x.result})`;
  return `${mark}${safe(x.name)} ${x.side === 'over' ? 'Over' : 'Under'} ${x.line} ${WORD[x.cat] ?? x.cat}${got}`;
}
// Returns posts in order; each carries the state to save once it has really been sent.
export function alerts(tracked, slate, state = {}, now = Date.now()) {
  const st = structuredClone(state), best = tracked.filter(x => x.top && x.tier === 'best'), posts = [], first = Math.min(...slate.games.map(g => Date.parse(g.start)));
  const add = (title, l, end) => posts.push({ text: [`*${title}*`, ...l, ...(end ? ['', end] : [])].join('\n'), state: structuredClone(st) });
  for (const d of [...new Set([...best.map(x => x.date), slate.date])].sort().slice(-2)) {
    const l = best.filter(x => x.date === d), ok = l.filter(x => !x.pulled);
    if (!st[d]) {
      if (d !== slate.date || !(now >= first - LEAD)) continue;
      st[d] = { seen: ok.map(key), pulled: [], final: false };
      if (ok.length) add(`Best Bets: ${day(d)}`, ok.map(pickLine));
      continue;
    }
    const s = st[d], fresh = ok.filter(x => outcome(x) === 'open' && (!s.seen.includes(key(x)) || s.pulled.includes(key(x)))), gone = l.filter(x => x.pulled && s.seen.includes(key(x)) && !s.pulled.includes(key(x)));
    if (fresh.length) { s.seen = [...new Set([...s.seen, ...fresh.map(key)])]; s.pulled = s.pulled.filter(k => !fresh.some(x => key(x) === k)); add(`NEW BEST BET${fresh.length > 1 ? 'S' : ''}!`, fresh.map(pickLine)); }
    if (gone.length) { s.pulled = [...s.pulled, ...gone.map(key)]; add('REMOVED: injury concern', gone.map(x => `${pickLine(x)} (${safe(x.pulled)})`)); }
    if (ok.length && !s.final && ok.every(x => outcome(x) !== 'open')) {
      s.final = true; const n = o => ok.filter(x => outcome(x) === o).length; add(`Results: ${day(d)}`, ok.map(pickLine), `${n('hit')} hit, ${n('miss')} missed`);
    }
  }
  return { posts, state: st };
}
export async function send(text, token, channel) {
  const r = await fetch('https://slack.com/api/chat.postMessage', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ channel, text }), signal: AbortSignal.timeout(15000) });
  const j = await r.json(); if (!j.ok) throw new Error(`Slack said: ${j.error}`);
}
// The user's schedule: every hour, a big check 3 hours before the first game, one an hour and one 30 minutes before every game, and one when the last game ends.
const HOUR = 36e5;
export function due(meta, today, now = Date.now()) {
  if (!meta || meta.today !== today) return true;
  const last = Date.parse(meta.builtAt), starts = meta.starts.map(s => Date.parse(s));
  if (now - last > HOUR - 5 * 60e3) return true;
  return starts.length > 0 && [Math.min(...starts) - LEAD, ...starts.flatMap(s => [s - HOUR, s - HOUR / 2])].some(t => last < t && now >= t);
}
// Late enough that the day's last game could be over, so it is worth asking for the scores.
export const mayBeOver = (meta, now = Date.now()) => !meta.allFinal && meta.starts.length > 0 && now >= Math.max(...meta.starts.map(s => Date.parse(s))) + 1.75 * HOUR;
