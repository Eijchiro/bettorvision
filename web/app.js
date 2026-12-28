import { onePer, stars, consensus, CATS, LINES, grade, PART, VERDICT, evaluate, assess, takeSide, rateParlay, SCALE, stat, avg } from './shared/engine.js';
import { icon } from './art.js';

const $ = (s, r = document) => r.querySelector(s), main = $('#main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => (/^https:\/\//.test(u ?? '') ? esc(u) : '#home');
const f1 = x => (Math.round(x * 10) / 10).toFixed(1), pct = x => (x * 100).toFixed(1) + '%', price = p => (p > 0 ? '+' : '') + p;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('bv-' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('bv-' + k, JSON.stringify(v)); } catch {} } };
let S, P, G, prefs = store.get('prefs', { tz: 'local', team: '' }), legs = store.get('legs', []), open = null, pk = { q: '', game: '', cat: '', n: 10 }, spot = {}, paused = false, filt = { q: '', cat: '', v: 'plays', game: '', side: '', sort: 'rating', n: 40 }, view = { n: 10, w: 'all' }, day, hday, custom = {};

/* ---------- helpers ---------- */
const tz = () => (prefs.tz === 'et' ? { timeZone: 'America/New_York' } : {});
const time = iso => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', ...tz() }) + (prefs.tz === 'et' ? ' ET' : '');
const dlong = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const dshort = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const stamp = iso => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...tz() });
const sprite = (sp, i, w) => { const h = w * sp.h / sp.w; return `<i style="width:${w}px;height:${h}px;background:url(${sp.src}) -${i % sp.cols * w}px -${Math.floor(i / sp.cols) * h}px/${sp.cols * w}px auto"></i>`; };
function logo(t, s = 56) {
  const sp = S.sprites?.logos, i = sp?.ids.indexOf(t.id) ?? -1;
  return i >= 0 ? `<span class="logo" style="--s:${s}px;padding:${s > 40 ? 8 : 0}px" role="img" aria-label="${esc(t.full)}">${sprite(sp, i, s > 40 ? s - 16 : s)}</span>`
    : `<img class="logo" style="--s:${s}px" src="https://a.espncdn.com/combiner/i?img=/i/teamlogos/nba/500/${esc(t.abbr.toLowerCase())}.png&w=120&h=120" alt="${esc(t.full)}">`;
}
function face(p, s = 64) {
  const sp = S.sprites?.faces, i = sp?.ids.indexOf(p.id) ?? -1, init = esc(p.name.split(' ').map(x => x[0]).slice(0, 2).join(''));
  return `<span class="face" style="--s:${s}px">${i >= 0 ? sprite(sp, i, s * 1.28) : S.sprites ? `<span class="init">${init}</span>` : `<img loading="lazy" data-init="${init}" src="https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/${esc(p.id)}.png&w=350&h=254" alt="">`}</span>`;
}
// Large photo and team backdrop: full-size files, never the small thumbnails.
const cell = (sp, i) => `<i class="shot" style="aspect-ratio:${sp.w}/${sp.h};background:url(${esc(sp.src)}) ${sp.cols > 1 ? i % sp.cols / (sp.cols - 1) * 100 : 0}% ${sp.rows > 1 ? Math.floor(i / sp.cols) / (sp.rows - 1) * 100 : 0}%/${sp.cols * 100}% ${sp.rows * 100}%"></i>`;
const bigFace = p => S.sprites ? `<span class="face">${cell(S.sprites.big[p.teamId], S.sprites.big[p.teamId].ids.indexOf(p.id))}</span>` : `<span class="face"><img data-init="${esc(p.name.split(' ').map(x => x[0]).slice(0, 2).join(''))}" src="https://a.espncdn.com/i/headshots/nba/players/full/${esc(p.id)}.png" alt=""></span>`;
const crest = t => S.sprites ? cell(S.sprites.crests, S.sprites.crests.ids.indexOf(t.id)) : `<img src="https://a.espncdn.com/i/teamlogos/nba/500-dark/${esc(t.abbr.toLowerCase())}.png" alt="">`;
// Poster colors: the darker team color is the ground, the other one is the accent (white if they are too close).
const lum = h => { const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
function ink(t) {
  let [c, a] = [t.color, t.alt].map(x => (/^#[0-9a-f]{6}$/i.test(x) ? x : '#263B39'));
  if (lum(c) > .3 && lum(a) < lum(c)) [c, a] = [a, c];
  if ((Math.max(lum(a), lum(c)) + .05) / (Math.min(lum(a), lum(c)) + .05) < 1.9) a = '#ffffff';
  return `--c:${c};--a:${a}`;
}
const art = t => `<span class="flat" style="${ink(t)}" aria-hidden="true"><span class="ghost">${crest(t)}</span><span class="mini">${crest(t)}</span></span>`;
const duel = g => `<span class="duel" aria-hidden="true">${[g.away, g.home].map((t, i) => `<span class="half h${i}" style="${ink(t)}"><span class="ghost">${crest(t)}</span><span class="mini">${crest(t)}</span></span>`).join('')}</span>`;
const facts = (big, small) => `<dl class="strip"><div class="bigs">${big.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</div><div class="smalls">${small.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v ?? '–')}</dd></div>`).join('')}</div></dl>`;
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
const lead = (g, t) => S.players.filter(p => p.gameId === g.id && p.teamId === t.id && p.starter).sort((x, y) => avg(y.log.slice(0, 10).map(v => v.pts)) - avg(x.log.slice(0, 10).map(v => v.pts)))[0];
document.addEventListener('error', e => { const t = e.target; if (t.dataset?.init) t.outerHTML = `<span class="init">${esc(t.dataset.init)}</span>`; }, true);
const tag = v => `<span class="tag ${v}">${VERDICT[v]}</span>`;
const bet = (e, short) => `${e.side ? e.side[0].toUpperCase() + e.side.slice(1) + ' ' : ''}${e.line} ${short ? CATS[e.cat].short : CATS[e.cat].label.toLowerCase()}`;
const href = (p, c) => `#prop-${p.id}-${c}`;
const team = p => { const g = G.get(p.gameId); return g.home.id === p.teamId ? g.home : g.away; };
const solo = (p, c) => (Object.keys(p.markets).some(k => LINES[k]) && Object.keys(p.props).length ? `#player-${p.id}${c ? '-' + c : ''}` : href(p, 'PTS'));
const nextUp = () => S.today && S.today !== S.date;
const vs = p => `${p.team} ${p.home ? 'vs' : 'at'} ${p.opp.abbr}`;
const li = (arr, k, ic) => `<ul class="li">${arr.map(x => `<li><span class="${k}">${icon(ic, 18)}</span><span>${esc(x)}</span></li>`).join('')}</ul>`;
const status = g => g.state === 'pre' ? time(g.start) : g.state === 'in' ? 'Live · ' + g.status : g.status;
const empty = (t, s) => `<div class="empty"><b>${t}</b>${s}</div>`;
const search = v => `<form class="search" role="search">${icon('finder')}<input id="q" type="search" placeholder="Player, team or prop" aria-label="Search player, team or prop" value="${esc(v)}" autocomplete="off"></form>`;
const pick = r => ({ p: P.get(r.id), ev: P.get(r.id).props[r.cat] });
const sortGames = a => [...a].sort((x, y) => (hasFav(y) - hasFav(x)) || x.start.localeCompare(y.start));
const hasFav = g => +(prefs.team && [g.home.abbr, g.away.abbr].includes(prefs.team));
const foot = () => `<footer class="foot"><p>Lines, scores and injuries come from ESPN; the listed line is DraftKings' number as ESPN shows it. ${S.snapshot ? 'This is a saved copy from' : 'Updated'} ${stamp(S.builtAt)}.</p><p>BettorVision is a research guide, not a sportsbook. No pick is guaranteed. If betting stops being fun, free help in the US is at 1-800-GAMBLER.</p></footer>`;

function poster(g) {
  const n = S.players.filter(p => p.gameId === g.id && Object.keys(p.props).length).length;
  return `<a class="poster" href="#game-${g.id}">${duel(g)}
  <div class="cap"><span class="when">${g.state !== 'pre' && g.home.score != null ? `${g.away.score}–${g.home.score} · ` : ''}${esc(status(g).replace('Live · ', ''))}</span><h3 class="display">${esc(g.away.name)} <small>at</small> ${esc(g.home.name)}</h3><p>${icon('pin', 16)}${esc(g.place ?? g.home.city)}</p><span class="go">${n ? `Explore ${n} players` : 'View matchup'} ${icon('next', 16)}</span></div></a>`;
}
function pickRow({ p, ev }) {
  return `<a class="pick" href="${solo(p)}">${face(p, 62)}<div><h3>${esc(p.name)}</h3><p class="small muted">${vs(p)}, ${time(G.get(p.gameId).start)}</p><p class="small">${esc(ev.pros[1] ?? ev.pros[0] ?? ev.headline)}</p></div><div class="ln"><b>${bet(ev, 1)}</b>${tag(ev.verdict)}</div></a>`;
}
// Hit rates over any stretch of games, like the prop research sites show.
const sideFor = ev => (ev.side && ev.verdict !== 'avoid' ? ev.side : 'over');
const spanRate = (p, ev, n) => { const l = p.log.slice(0, n), s = sideFor(ev); return { n: l.length, h: l.filter(x => grade(stat(x, ev.cat), ev.line, s) === 'hit').length }; };
const heatCell = r => { const v = r.n ? r.h / r.n : null; return `<td class="hc ${v == null ? '' : v >= .7 ? 'h4' : v >= .55 ? 'h3' : v > .4 ? 'h2' : 'h1'}">${v == null ? '–' : Math.round(v * 100) + '%'}<small>${r.n ? `${r.h}/${r.n}` : ''}</small></td>`; };
const board = l => `<div class="scroll tb" tabindex="0" role="region" aria-label="Props"><table><thead><tr><th>#</th><th class="l">Player</th><th class="l">Prop</th><th>Chance</th><th>L5</th><th>L10</th><th>L20</th><th>Season</th><th>vs opp</th><th title="With the same teammates in and out as tonight">Tonight’s lineup</th><th>Rating</th></tr></thead><tbody>${l.map(({ p, ev }, i) => { const s = sideFor(ev), c = ev.chance == null ? null : s === ev.lean ? ev.chance : 1 - ev.chance, o = p.log.filter(x => x.opp === p.opp.abbr); return `<tr><td class="mono muted">${i + 1}</td><td class="l"><a class="pl" href="${href(p, ev.cat)}">${face(p, 42)}<span><b>${esc(p.name)}</b><small>${vs(p)}</small></span></a></td><td class="l"><b>${s === 'over' ? 'O' : 'U'} ${ev.line}</b> ${CATS[ev.cat].short}${moved(p, ev) ? `<small class="now">${moved(p, ev)}</small>` : ''}</td><td class="mono"><b>${c == null ? '–' : Math.round(c * 100) + '%'}</b></td>${[5, 10, 20, 99].map(n => heatCell(spanRate(p, ev, n))).join('')}${heatCell({ n: o.length, h: o.filter(x => grade(stat(x, ev.cat), ev.line, s) === 'hit').length })}${ev.lineup && s === ev.lean ? heatCell(ev.lineup).replace('<td', `<td title="${esc(ev.lineup.who)}"`) : heatCell({ n: 0, h: 0 })}<td>${tag(ev.verdict)}</td></tr>`; }).join('')}</tbody></table></div>`;
function pcard(p, ev, got) {
  return `<a class="pcard" href="${href(p, ev.cat)}"><div class="top">${face(p, 66)}<div><h3>${esc(p.name)}</h3><p class="small muted">${vs(p)}</p></div></div><div><p class="bet">${ev.verdict === 'none' ? `${ev.line} ${CATS[ev.cat].label.toLowerCase()}` : bet(ev)}</p></div><p class="small">${esc(ev.headline)}</p><div class="foot-row foot" style="border:0;padding:0;display:flex">${tag(ev.verdict)}<span>Full analysis</span></div></a>`;
}

/* ---------- pages ---------- */
const pages = {
  home() {
    if (!S.games.some(g => g.id === open)) open = null;
    const gs = sortGames(S.games).sort((a, b) => (a.state === 'post') - (b.state === 'post')), picks = topPicks(), starred = stars(picks);
    return `<div class="home">
    <section class="stage${open ? ' open' : ''}" aria-labelledby="h-games"><div class="wall" aria-hidden="true">${open ? duel(G.get(open)) : ''}</div><div class="stage-in"><div class="stage-head"><h1 id="h-games">${nextUp() ? 'Next games' : "Today's games"}</h1><p>${dlong(S.date)}, <span class="mono">${gs.length}</span> ${gs.length === 1 ? 'game' : 'games'}</p></div>
    ${gs.length ? `<div class="gamebar" role="group" aria-label="All games today">${gs.map(g => `<button class="tile" data-game="${g.id}" aria-pressed="${g.id === open}" aria-label="${esc(g.away.name)} at ${esc(g.home.name)}, ${esc(short(g))}"><span class="tl">${logo(g.away, 26)}${logo(g.home, 26)}</span><span class="tt"><b>${esc(g.away.abbr)} @ ${esc(g.home.abbr)}</b><span class="mono">${esc(short(g))}</span></span></button>`).join('')}</div>
    <div class="show" aria-live="polite">${open ? showdown(G.get(open)) : ''}</div>` : empty('No NBA games today', 'Check the schedule for the next game day.')}</div></section>
    <section class="reel" aria-labelledby="h-best"><div class="reel-head"><h2 id="h-best">Best bets</h2>
      ${tonight(picks)}<div class="actions">${picks.length ? '<a class="btn cta" href="#best">See why</a>' : '<a class="btn cta" href="#finder">Open Prop finder</a>'}<span class="pan" hidden><button class="btn round" data-pan="-1" aria-label="Previous picks">${icon('prev')}</button><button class="btn round" data-pan="1" aria-label="More picks">${icon('next')}</button><button class="btn round" data-pause aria-pressed="${paused}" aria-label="Pause moving picks">${icon(paused ? 'play' : 'pause')}</button></span></div></div>
    ${picks.length ? `<div class="belt"><div class="track">${picks.map(x => snap(x, 0, starred.has(x))).join('')}</div></div>` : empty('No best bet right now', 'Nothing is strong enough yet. We check again as lines come in.')}<div class="page tight">${covered()}</div></section>
    ${strongPicks()}<div class="page">${foot()}</div></div>`;
  },
  games() {
    const days = [S.date, ...new Set(S.upcoming.map(g => g.date))], d = day ?? S.date, t = filt.team ?? '', all = d === S.date ? sortGames(S.games) : S.upcoming.filter(g => g.date === d);
    const list = all.filter(g => !t || [g.home.abbr, g.away.abbr].includes(t));
    return page('Games and matchups', 'Pick a game to see its players and props.', `
    <div class="chips">${days.map(x => `<button class="chip" data-day="${x}" aria-pressed="${x === d}">${x === S.today ? 'Today' : new Date(x + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</button>`).join('')}</div>
    <div class="filters" style="max-width:260px"><label>Team<select id="f-team">${opt('', 'All teams', t)}${teams().map(x => opt(x, x, t)).join('')}</select></label></div>
    ${list.length ? `<div class="grid">${list.map(g => d === S.date ? poster(g) : poster(g).replace(/<a class="poster" href="[^"]+"/, '<div class="poster"').replace(/<span class="go">.*?<\/span>/, '').replace(/<\/a>$/, '</div>')).join('')}</div>` : empty('No games match', 'Try another date or team.')}`);
  },
  game(id) {
    const g = G.get(id); if (!g) return missing();
    const ps = S.players.filter(p => p.gameId === id), mins = p => avg(p.log.slice(0, 10).map(x => x.min)) || 0, byMin = l => l.sort((a, b) => mins(b) - mins(a));
    const no = i => /out|doubtful/i.test(i.status), sick = t => (S.injuries ?? []).filter(i => i.teamId === t.id && no(i)), gone = new Set((S.injuries ?? []).filter(no).map(i => i.playerId));
    const flame = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c1 4 5 6 5 11a5 5 0 01-10 0c0-2 1-3 2-4 .5 1.500 1 2 2 2.500C11.500 9 10.500 6 12 3z"/></svg>';
    // Both sides of every line. When one side is rated, the other side is the one to avoid.
    const box = (p, x, side) => { const v = side === x.side ? x.verdict : ['best', 'strong'].includes(x.verdict) ? 'avoid' : 'none'; return `<a class="bx ${v}" href="${solo(p, x.cat)}"><b>${short3(x.cat)}${v === 'best' ? flame : ''}</b><span class="mono">${side} ${x.line}</span><i>${BADGE[v]}</i></a>`; };
    const top = (p, kind) => { const l = p.log.slice(0, 10); return `${face(p, 42)}<div><h3>${kind === 'Unavailable' ? esc(p.name) : `<a class="open" href="${solo(p)}">${esc(p.name)}</a>`}</h3><p>${esc(p.pos)} · ${kind}</p><p class="mono">${l.length ? `${f1(mins(p))} MIN · ${l.filter(x => x.st).length} starts / L${l.length}` : 'No recent games'}</p></div>`; };
    const row = (p, kind) => { const e = SEQ.map(c => p.props[c]).filter(Boolean).sort((a, b) => RANK[a.verdict] - RANK[b.verdict]), t = e[0]?.verdict; return `<article class="dk"><div class="dk-top">${top(p, kind)}${t && RANK[t] < 3 ? `<span class="bdg ${t}">${t === 'best' ? flame : ''}${BADGE[t]}</span>` : ''}</div>${e.length ? `<div class="bxs" tabindex="0" role="group" aria-label="${esc(p.name)} props">${e.map(x => [x.side ?? 'over', (x.side ?? 'over') === 'over' ? 'under' : 'over'].map(d => box(p, x, d)).join('')).join('')}</div>` : `<p class="nil">${g.state === 'pre' ? 'No lines yet. Tap to see stats.' : 'No prop lines'}</p>`}</article>`; };
    const hurt = i => { const p = P.get(i.playerId); return `<article class="dk off"><div class="dk-top">${p ? top(p, 'Unavailable') : `${face({ id: i.playerId, name: i.name }, 42)}<div><h3>${esc(i.name)}</h3><p>${esc(i.pos ?? '')} · Unavailable</p></div>`}<span class="bdg out">${esc(i.status)}</span></div></article>`; };
    const board = t => { const l = ps.filter(p => p.teamId === t.id && !gone.has(p.id)), st = byMin(l.filter(p => p.starter)), be = byMin(l.filter(p => !p.starter && (Object.keys(p.props).length || mins(p) >= 15))), ot = byMin(l.filter(p => !st.includes(p) && !be.includes(p))), h = sick(t), sec = (n, x) => (x ? `<h4>${n}</h4>${x}` : '');
      return `<section class="board"><header>${logo(t, 34)}<div><h2>${esc(t.full)}</h2><p>${esc(t.record ?? '')}</p></div><span class="lbl">Team player prop board</span></header><div class="b-in">${sec('Starters', st.length ? `<div class="dks">${st.map(p => row(p, 'Starter')).join('')}</div>` : '')}${sec('Bench', be.length ? `<div class="dks">${be.map(p => row(p, 'Bench')).join('')}</div>` : '')}${sec('Other players to analyze', ot.length ? `<div class="pills">${ot.map(p => `<a href="${solo(p)}">${esc(p.name)}</a>`).join('')}</div>` : '')}${sec('Injured / unavailable players', h.length ? `<div class="dks">${h.map(hurt).join('')}</div>` : S.injuries ? '' : '<p>The injury report could not be loaded.</p>')}</div></section>`; };
    return `<div class="page court"><header class="g-head"><a class="btn round" href="#games" aria-label="All games">${icon('prev')}</a><h1>${esc(g.away.name)} at ${esc(g.home.name)}</h1><p class="mono">${g.state !== 'pre' && g.home.score != null ? `${g.away.score}–${g.home.score}` : esc(time(g.start))}</p>${key()}</header>
    <div class="boards">${[g.away, g.home].map(board).join('')}</div>${foot()}</div>`;
  },
  // Full screen: one player and the ring of props.
  player(id) {
    const p = P.get(id), g = p && G.get(p.gameId); if (!p) return missing();
    if (!lineup(g).includes(p)) return pages.prop(id, 'PTS'); // no lines yet: his stats, last 10 and matchup are still there
    spot[g.id] = lineup(g).indexOf(p);
    return `<div class="solo"><h1 class="sr">${esc(p.name)}</h1>${heroHTML(g)}</div>`;
  },
  best() {
    const l = topPicks(), b = S.tracked.best, real = l.some(x => x.ev.verdict === 'best');
    return page('Best bets', dlong(S.date), `${covered()}${l.length ? `${real ? '' : `<p class="muted">Nothing earned Best Bet, so these are the strongest we found.</p>`}${l.map(bestCard).join('')}` : empty('No best bet right now', 'Nothing is strong enough yet. We check again as lines come in.')}`, '<a class="btn main" href="#history">Best bets history</a>');
  },
  history: () => past(S.tracked.best, 'Best bets history', 'Finished Best Bets will be listed here by date.', '<a class="btn" href="#best">Back to Best bets</a>'),
  stronghistory: () => past(S.strong ?? { won: 0, lost: 0, open: 0, picks: [] }, 'Strong picks history', 'The Strong picks shown on Home will be listed here once their games finish.', '<a class="btn" href="#home">Back to Home</a>'),
  finder() {
    const q = filt.q.toLowerCase().trim(), rank = { best: 0, strong: 1, consider: 2, avoid: 3, none: 4 };
    const catQ = Object.keys(CATS).find(c => [CATS[c].short, CATS[c].label, c].some(x => x.toLowerCase() === q));
    let all = S.players.flatMap(p => Object.values(p.props).map(ev => ({ p, ev }))).filter(({ p, ev }) => (!filt.cat || ev.cat === filt.cat) && (!filt.v || (filt.v === 'plays' ? ['best', 'strong', 'consider'].includes(ev.verdict) : ev.verdict === filt.v)) && (!filt.game || p.gameId === filt.game) && (!filt.side || ev.side === filt.side)
      && (!q || (catQ ? ev.cat === catQ : [p.name, p.team, team(p).full].some(x => x.toLowerCase().includes(q)))));
    if (filt.v) all = onePer(all);
    const by = { l5: 5, l10: 10, l20: 20, season: 99 }[filt.sort], rateOf = x => { const r = spanRate(x.p, x.ev, by); return r.n < Math.min(by, 5) ? -1 : r.h / r.n; };
    all.sort(by ? (a, b) => rateOf(b) - rateOf(a) || rank[a.ev.verdict] - rank[b.ev.verdict] : filt.sort === 'player' ? (a, b) => a.p.name.localeCompare(b.p.name) : filt.sort === 'time' ? (a, b) => G.get(a.p.gameId).start.localeCompare(G.get(b.p.gameId).start) || rank[a.ev.verdict] - rank[b.ev.verdict] : (a, b) => begun(a.p) - begun(b.p) || rank[a.ev.verdict] - rank[b.ev.verdict] || (b.ev.chance ?? 0) - (a.ev.chance ?? 0));
    return page('Prop finder', filt.v === 'plays' ? 'Each player’s best prop, ranked from the most likely to hit.' : 'Every prop with a posted line.', `${key()}
    <p class="rec"><span class="muted">Record since ${dshort(S.tracked.since)}</span>${tag('best')}${tally(S.tracked.finder.all)}${S.tracked.finder.all.open ? `<span class="muted">${S.tracked.finder.all.open} waiting</span>` : ''}</p>
    <div class="chips" role="group" aria-label="Prop type"><button class="chip" data-cat="" aria-pressed="${!filt.cat}">All</button>${Object.keys(CATS).map(c => `<button class="chip" data-cat="${c}" aria-pressed="${filt.cat === c}" title="${CATS[c].label}">${CATS[c].short}</button>`).join('')}</div>
    <div class="filters"><label>Rating<select id="f-v">${opt('plays', 'Plays only', filt.v)}${opt('', 'Everything', filt.v)}${Object.entries(VERDICT).map(([k, v]) => opt(k, v, filt.v)).join('')}</select></label><label>Game<select id="f-game">${opt('', 'All games', filt.game)}${S.games.map(g => opt(g.id, `${g.away.abbr} at ${g.home.abbr}`, filt.game)).join('')}</select></label><label>Direction<select id="f-side">${opt('', 'Over and under', filt.side)}${opt('over', 'Over', filt.side)}${opt('under', 'Under', filt.side)}</select></label><label>Sort by<select id="f-sort">${opt('rating', 'Rating', filt.sort)}${opt('time', 'Game time', filt.sort)}${opt('player', 'Player', filt.sort)}${opt('l5', 'Last 5 hit rate', filt.sort)}${opt('l10', 'Last 10 hit rate', filt.sort)}${opt('l20', 'Last 20 hit rate', filt.sort)}${opt('season', 'Season hit rate', filt.sort)}</select></label></div>
    <p class="muted" role="status">${all.length} ${all.length === 1 ? 'prop' : 'props'}</p>${all.length ? `${board(all.slice(0, filt.n))}${all.length > filt.n ? `<button class="btn" data-more style="justify-self:center">Show more</button>` : ''}` : empty(filt.v === 'plays' ? 'No plays here' : 'No props match', filt.v === 'plays' ? 'Set Rating to Everything to see all props.' : 'Try clearing a filter or checking the spelling.')}`, search(filt.q));
  },
  prop(id, cat) {
    const p = P.get(id); if (!p || !CATS[cat]) return missing();
    const m = p.markets[cat], g = G.get(p.gameId), key = id + cat, mine = custom[key], line = mine ?? m?.line ?? null, l10 = p.log.slice(0, 10);
    const ev = mine != null && mine !== m?.line ? evaluate(engineP(p), cat, { line: mine }) : p.props[cat] ?? evaluate(engineP(p), cat, null);
    const v = l10.map(x => stat(x, cat)), split = h => { const a = p.log.filter(x => x.home === h); return a.length ? `${f1(avg(a.map(x => stat(x, cat))))} in ${a.length}` : 'None yet'; };
    const am = a => f1(avg(a.map(x => x.min)));
    const change = [...p.questionable.map(x => `${x.name} is not certain to play. Their status could change ${p.name}'s role.`), 'A late scratch or a surprise starting lineup.'].filter(Boolean);
    const cols = [['PTS', x => x.pts], ['REB', x => x.reb], ['AST', x => x.ast], ['3PM', x => x.tpm], ['P+A', x => x.pts + x.ast], ['PRA', x => x.pts + x.reb + x.ast], ['MIN', x => x.min]];
    const opp = CATS[cat].parts.map(k => [PART[k], p.opp.allow[k], p.opp.allowRaw?.[k]]), h2h = p.log.filter(x => x.opp === p.opp.abbr);
    return `<div class="page"><section class="banner" style="${ink(team(p))}"><div class="top">${art(team(p))}<div class="photo">${bigFace(p)}</div><div class="who"><p>${esc(team(p).full)}${p.num ? ` | #${esc(p.num)}` : ''} | ${esc({ G: 'Guard', F: 'Forward', C: 'Center' }[p.pos] ?? p.pos)}</p><h1 class="display">${esc(p.name.split(' ')[0])}<br>${esc(p.name.split(' ').slice(1).join(' '))}</h1><p><a href="#game-${g.id}">${p.home ? 'vs' : 'at'} ${esc(p.home ? g.away.full : g.home.full)}</a>, ${esc(status(g))}</p>${p.injury ? `<p><span class="tag avoid">${esc(p.injury.status)}</span></p>` : ''}</div></div>
    ${facts([['PPG', 'pts'], ['RPG', 'reb'], ['APG', 'ast'], ['3PM', 'tpm']].map(([k, f]) => [k, f1(avg(p.log.map(x => x[f])))]), [['Height', p.bio?.height], ['Weight', p.bio?.weight], ['Age', p.bio?.age ? p.bio.age + ' years' : null], ['Birthdate', p.bio?.born ? new Date(p.bio.born + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null], ['College', p.bio?.college], ['NBA season', p.bio?.season != null ? (p.bio.season <= 1 ? 'Rookie' : nth(p.bio.season)) : null], ['Minutes', f1(avg(p.log.map(x => x.min)))], ['Games started', `${p.log.filter(x => x.st).length} of ${p.log.length}`]])}</section>
    <nav class="chips" aria-label="Prop type">${Object.keys(CATS).map(c => `<a class="chip" href="${href(p, c)}" ${c === cat ? 'aria-current="page"' : ''}>${p.props[c] ? `<span class="dot ${p.props[c].verdict}"></span>` : ''}${CATS[c].short}${p.props[c] ? `<span class="small" style="font-weight:600">${VERDICT[p.props[c].verdict]}</span>` : ''}</a>`).join('')}</nav>
    <div class="detail"><div class="stack lead"><section class="card verdict"><div class="tags">${tag(ev.verdict)}${mine != null && mine !== m?.line ? '<span class="tag info">Your line</span>' : ''}</div><p class="call">${ev.verdict === 'avoid' ? `Avoid the ${ev.side}` : ev.side ? bet(ev) : 'No play'}</p><p>${esc(ev.headline)}${p.locked?.[cat] && p.locked[cat].line !== ev.line ? ` <b>Our Best Bet today is ${bet(p.locked[cat])}, picked before the line moved.</b>` : ''}</p>
      <div><label for="line"><b>Line</b></label><div class="stepper"><button class="btn round" data-step="-1" aria-label="Lower line">–</button><input class="num" id="line" inputmode="decimal" value="${line ?? ''}" placeholder="–"><button class="btn round" data-step="1" aria-label="Raise line">+</button>${mine != null && m ? '<button class="btn" data-reset>Reset</button>' : ''}</div><p class="small muted" style="margin-top:8px">${m ? `Listed: ${m.line}${m.over != null ? `, over ${price(m.over)}` : ''}${m.under != null ? `, under ${price(m.under)}` : ''}. ${esc(m.source)}, checked ${stamp(S.builtAt)}.` : 'No line has been published. Enter the one you see and we will check it.'}${mine != null && mine !== m?.line ? ' Your line has no price, so this assumes a standard −110.' : ''}</p></div>
      ${ev.proj != null ? `<dl class="facts"><div><dt>Projection</dt><dd>${f1(ev.proj)}</dd></div>${ev.h10 != null ? `<div><dt>${ev.lean === 'over' ? 'Over' : 'Under'}, last ${ev.n10}</dt><dd>${ev.h10} of ${ev.n10}</dd></div><div><dt>This season</dt><dd>${ev.hs} of ${ev.ns}</dd></div>` : ''}</dl>` : ''}
      ${m ? `<button class="btn main" data-legs="${p.id}:${cat}" data-add>${inLegs(p.id, cat) ? 'In your parlay' : 'Add to parlay'}</button>` : ''}</section>
      <section class="card"><details open><summary>${['best', 'strong', 'consider'].includes(ev.verdict) ? 'Why we like it' : 'What supports it'}</summary><div>${ev.pros.length ? li(ev.pros, 'g', 'ok') : '<p class="muted">Nothing stands out.</p>'}</div></details><details open><summary>Risks to consider</summary><div>${ev.cons.length ? li(ev.cons, 'b', 'no') : '<p class="muted">Nothing specific beyond normal game-to-game swings.</p>'}</div></details><details><summary>What could change this</summary><div>${li(change, 'w', 'clock')}</div></details></section>
</div>
    <div class="stack">
      <section class="card"><h2>${CATS[cat].label}: last ${l10.length} games</h2><p class="muted">${line != null ? `${ev.over10 ?? v.filter(x => x > line).length} of ${l10.length} went over ${line}. ` : 'No line posted, so games are not marked. '}Average ${f1(avg(v))}. Newest game is on the left.</p>${chart(l10, v, line, cat)}</section>
      ${optionCard(p, cat, ev?.line)}${lastMet(p, cat, line)}
      <section class="card"><h2 style="margin-bottom:8px">Game by game</h2><div class="scroll" tabindex="0" aria-label="Last 10 games table"><table><thead><tr><th>Date</th><th class="l">Game</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${l10.map(x => `<tr><td>${dshort(x.date)}</td><td class="l">${x.home ? 'vs' : 'at'} ${esc(x.opp)}</td>${cols.map(c => `<td>${c[1](x)}</td>`).join('')}</tr>`).join('')}</tbody><tfoot><tr><td>Average</td><td></td>${cols.map(c => `<td>${f1(avg(l10.map(c[1])))}</td>`).join('')}</tr></tfoot></table></div></section>
      <section class="card">
        <details open><summary>Playing time and role</summary><div>${p.role ? `<p><b>Bigger role lately:</b> ${f1(p.role.shots[1])} shots a game over the last 5, up from ${f1(p.role.shots[0])}, with ${esc(p.role.out.slice(0, 3).join(', '))} out. This is for context and does not raise the rating.</p>` : ''}<dl class="facts"><div><dt>Last 5 games</dt><dd>${am(p.log.slice(0, 5))} min</dd></div><div><dt>Season</dt><dd>${am(p.log)} min</dd></div><div><dt>Shots, last 10</dt><dd>${f1(avg(l10.map(x => x.fga)))}</dd></div><div><dt>Threes tried, last 10</dt><dd>${f1(avg(l10.map(x => x.tpa)))}</dd></div><div><dt>Started</dt><dd>${l10.filter(x => x.st).length} of ${l10.length}</dd></div></dl></div></details>
        <details open><summary>Matchup with ${esc(p.opp.abbr)}</summary><div><p>${esc(p.opp.abbr)} against ${p.posName}, per game: ${opp.map(([n, a, r]) => a == null ? '' : `<b>${f1(r)} ${n}</b> (${Math.abs((a - 1) * 100).toFixed(0)}% ${a >= 1 ? 'more' : 'fewer'} than average)`).join(', ')}.</p><p style="margin-top:8px">Pace is ${Math.abs((p.opp.pace - 1) * 100).toFixed(1)}% ${p.opp.pace >= 1 ? 'faster' : 'slower'} than the league.${g.spread != null ? ` The spread is ${Math.abs(g.spread)}, so blowout risk is ${Math.abs(g.spread) >= 11.5 ? 'high' : Math.abs(g.spread) >= 7.5 ? 'moderate' : 'low'}.` : ''}</p><p style="margin-top:8px">${h2h.length ? `Already faced ${esc(p.opp.abbr)} this season: ${h2h.map(x => `${stat(x, cat)} on ${dshort(x.date)}`).join(', ')}. ` : `Has not faced ${esc(p.opp.abbr)} this season.`}</p><p class="small muted" style="margin-top:8px">Who will guard ${esc(p.name)} is not available from free sources.</p></div></details>
        <details><summary>Home and away</summary><div><dl class="facts"><div><dt>Home average</dt><dd>${split(1)}</dd></div><div><dt>Away average</dt><dd>${split(0)}</dd></div></dl></div></details>
        <details><summary>Teammates and injuries</summary><div>${p.absences.length ? `<ul class="li">${p.absences.map(a => `<li><span class="w">${icon('injuries', 18)}</span><span><b>${esc(a.name)}</b> is out. ${a.split ? `In ${a.split.games} games without them, ${esc(p.name)} averages ${f1(Math.abs(a.split.min))} ${a.split.min >= 0 ? 'more' : 'fewer'} minutes and ${f1(Math.abs(a.split.pts))} ${a.split.pts >= 0 ? 'more' : 'fewer'} points.` : 'There are not enough games to measure the effect.'}</span></li>`).join('')}</ul>` : 'No regular teammate is ruled out.'}${p.questionable.length ? `<p style="margin-top:8px">Not certain to play: ${p.questionable.map(x => esc(x.name)).join(', ')}.</p>` : ''}${p.injury ? `<p style="margin-top:8px"><b>${esc(p.name)}: ${esc(p.injury.status)}.</b> ${esc(p.injury.note)} <span class="muted">(${stamp(p.injury.updated)})</span></p>` : ''}</div></details>
        <details><summary>All the checks</summary><div>${ev.checks.length ? `<ul class="li">${ev.checks.map(c => `<li><span class="${c.ok ? 'g' : 'b'}">${icon(c.ok ? 'ok' : 'no', 18)}</span><span><b>${c.label}: ${c.ok ? 'pass' : 'fail'}.</b> ${esc(c.note)}</span></li>`).join('')}</ul><h4 style="margin:16px 0 8px">To be a Best bet</h4><ul class="li">${ev.bestChecks.map(c => `<li><span class="${c.ok ? 'g' : 'b'}">${icon(c.ok ? 'ok' : 'no', 18)}</span><span><b>${c.label}: ${c.ok ? 'pass' : 'fail'}.</b> ${esc(c.note)}</span></li>`).join('')}</ul>` : 'Checks need a line.'}</div></details>
      </section></div></div>${foot()}</div>`;
  },
  parlay() {
    const l = legs.map(legOf).filter(Boolean);
    const R = S.parlays ?? { today: [], doubles: { won: 0, lost: 0, open: 0 }, triples: { won: 0, lost: 0, open: 0 }, past: [] };
    const combo = x => { const live = x.legs.some(g => G.get(g.gameId)?.state !== 'pre'), f = assess(x.legs.map(g => ({ p: P.get(g.id) ?? { ...g, opp: { abbr: g.opp } }, ev: { ...g, verdict: g.tier } }))), done = x.win != null || x.void;
      return `<div class="card combo"><div class="row-head"><h3>${x.legs.length}-leg parlay</h3>${done ? how(x) : live ? '<span class="tag none">Started</span>' : x.risky ? '<span class="tag consider">Riskier</span>' : `<span class="tag ${f.verdict}">${f.label}</span>`}</div>${x.risky && !done ? `<p class="small muted">No strong parlay today. This is the best one available, so bet less or skip it.${x.legs.some(l => P.get(l.id)?.questionable.length) ? ' A key teammate is not certain to play, which could change it.' : ''}</p>` : ''}${legList(x)}${done || live ? '' : `${f.breakEven ? `<p class="small muted">Must land more than ${pct(f.breakEven)} of the time to pay off at these prices.</p>` : ''}<button class="btn main" data-legs="${x.legs.map(r => `${r.id}:${r.cat}:${r.side}`).join(',')}">Use this parlay</button>`}</div>`; };
    const kinds = [['Best doubles', '2 legs. Both must hit.', 2, 'No good double right now'], ['Best triples', '3 legs. All three must hit, so these lose more often.', 3, 'No good triple right now']];
    return page('Parlay', S.early ? `${dlong(S.date)}. Early look, so these can change until the full check.` : '', `${kinds.map(([h, sub, k, none]) => { const l = R.today.filter(x => x.legs.length === k); return `<section class="stack"><div><h2>${h}</h2><p class="muted">${sub}</p></div>${l.length ? `<div class="grid combos">${l.map(combo).join('')}</div>` : empty(...(S.games.some(g => g.state === 'pre') ? [none, 'It takes Best Bet, Strong or Lean picks from different games, with nobody in doubt.'] : ["Today's games have all started", 'New suggestions show up when the last game ends.']))}</section>`; }).join('')}
    <section class="stack" id="build"><div><h2>Build your own</h2><p class="muted">Tap Over or Under to add a prop.</p></div><div class="build">${myParlay(l)}${picker()}</div></section>
    <section class="card"><div class="row-head"><h2>Parlay history</h2></div><p class="rec"><span class="muted">Doubles</span>${tally(R.doubles)}<span class="muted">Triples</span>${tally(R.triples)}${R.doubles.open + R.triples.open ? `<span class="muted">${R.doubles.open + R.triples.open} waiting</span>` : ''}</p>${byDay(R.past, l => `<div class="grid combos past">${l.map(x => `<div class="combo"><div class="row-head"><h3>${x.legs.length}-leg parlay</h3>${how(x)}</div>${legList(x)}</div>`).join('')}</div>`) || '<p class="muted">Finished parlays will be listed here with a hit or miss for each leg.</p>'}</section>`);
  },
  preferences() {
    return page('Preferences', 'Saved in this browser only.', `<section class="card" style="max-width:520px"><div class="stack filters" style="display:grid;grid-template-columns:1fr"><label>Show times in<select id="p-tz">${opt('local', 'My time zone', prefs.tz)}${opt('et', 'Eastern Time (NBA)', prefs.tz)}</select></label><label>Favorite team, shown first<select id="p-team">${opt('', 'None', prefs.team)}${teams(true).map(x => opt(x, x, prefs.team)).join('')}</select></label></div></section>`);
  },
};
const page = (h, sub, body, extra = '') => `<div class="page"><header class="head"><div><h1>${h}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${extra}</header>${body}${foot()}</div>`;
const missing = () => page('Not on today\'s slate', 'This game or player is not part of the current slate.', '<a class="btn main" style="justify-self:start" href="#home">Back to home</a>');
const opt = (v, n, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(n)}</option>`;
const teams = () => [...new Set([...S.games, ...S.upcoming].flatMap(g => [g.home.abbr, g.away.abbr]))].sort();
const engineP = p => ({ ...p, games: p.log }), full = l => l.map(x => ({ ...x, p: engineP(x.p) }));
const note = n => `<li><span class="${{ ok: 'g', warn: 'w', bad: 'b' }[n.t]}">${icon({ ok: 'ok', warn: 'clock', bad: 'no' }[n.t], 18)}</span><span>${esc(n.s)}</span></li>`;
const be = a => a.breakEven ? `<p class="small" style="margin-bottom:12px">At the listed prices, this combination has to land more than <b>${pct(a.breakEven)}</b> of the time to break even. A sportsbook may offer a different combined price.</p>` : '';
// Picks already posted for games that have started: shown as they were posted, with the result once final.
const posted = () => (S.tracked.tonight ?? []).filter(x => x.ev && !x.pulled && P.has(x.id) && !S.picks.top.some(r => r.id === x.id && r.cat === x.cat)).map(x => ({ p: P.get(x.id), ev: { ...x.ev, cat: x.cat, line: x.line, side: x.side, price: x.price, verdict: x.tier }, got: x }));
const outcome = x => (x.win != null ? (x.win ? 'hit' : 'miss') : x.void ? (x.result != null ? 'push' : 'void') : null);
const badge = x => { const o = x && outcome(x); return !x ? '' : !o ? '<span class="res wait">Game under way</span>' : `<span class="res ${o}">${icon(o === 'hit' ? 'ok' : o === 'miss' ? 'no' : 'clock', 16)}<b>${o.toUpperCase()}</b>${x.result != null ? `<span class="mono">${x.result}</span>` : ''}</span>`; };
// Home only: the picks on show, green when most of them hit, red when they did not.
const tonight = l => { const o = l.map(x => x.got && outcome(x.got)); if (!l.length || o.some(x => !x)) return ''; const h = o.filter(x => x === 'hit').length, n = h + o.filter(x => x === 'miss').length; return n ? `<div class="night ${h * 2 > n ? 'up' : h * 2 < n ? 'down' : ''}" role="status"><span class="mono">${h}/${n}</span> hit</div>` : ''; };
const begun = p => +(G.get(p.gameId).state !== 'pre'); // props in games under way sort last
/* ---------- home: click a game to open its matchup ---------- */
const short = g => g.state === 'pre' ? time(g.start).replace(/ (AM|PM)$/, (_, x) => x[0].toLowerCase()) : g.home.score != null ? `${g.away.score}–${g.home.score}` : 'Live';
const showdown = (g, move) => `<div class="cast" aria-hidden="true">${[g.away, g.home].map(t => { const p = lead(g, t); return `<div class="side"><span class="halo">${crest(t)}</span>${p ? `<div class="fill${move ? ' rise' : ''}">${bigFace(p)}</div>` : ''}</div>`; }).join('')}</div>
  <div class="bill">${[g.away, g.home].map((t, i) => { const p = lead(g, t); return `<div class="bt b${i}"><b class="display">${esc(t.name)}</b>${p ? `<a href="${solo(p)}">${esc(p.name)}</a>` : ''}</div>`; }).join(`<div class="mid"><span class="mono">${g.state !== 'pre' && g.home.score != null ? `${g.away.score}–${g.home.score}` : esc(time(g.start))}</span><span>${esc(g.state === 'pre' ? g.place ?? g.home.city : g.status)}</span><a class="btn" href="#game-${g.id}">Open matchup</a></div>`)}</div>`;
function choose(id) {
  const el = $('.stage'), wall = $('.wall'), was = wall.lastElementChild; open = open === id ? null : id;
  el.classList.toggle('open', !!open); el.querySelectorAll('.tile').forEach(t => t.setAttribute('aria-pressed', t.dataset.game === open));
  [...wall.children].slice(0, -1).forEach(x => x.remove());
  if (!open) wall.innerHTML = ''; else { wall.insertAdjacentHTML('beforeend', duel(G.get(open))); if (!calm.matches) wall.lastElementChild.classList.add('in'); if (was) setTimeout(() => was.remove(), 700); }
  $('.show').innerHTML = open ? showdown(G.get(open), !calm.matches) : '';
}
/* ---------- home: the pick reel ---------- */
// Best first, then Strong, then Consider, one per player. Each card keeps its real rating.
// What the latest check covered. Before the big check (3 hours before the first game) the list can still change.
const covered = () => {
  const c = S.coverage; if (!c || !S.games.some(g => g.state === 'pre')) return '';
  const first = Math.min(...S.games.map(g => Date.parse(g.start)));
  return `<p class="muted covered">${S.early ? `Early look. The full check is ${new Date(first - 3 * 36e5).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}, and this list can change until then. ` : ''}Checked ${c.games} ${c.games === 1 ? 'game' : 'games'}, ${c.players} players and ${c.props} props.${c.waiting.length ? ` No lines yet for ${c.waiting.map(esc).join(', ')}.` : ''}${c.unplaced ? ` ${c.unplaced} ${c.unplaced === 1 ? 'player' : 'players'} with lines could not be rated.` : ''}</p>`;
};
// A finished-picks page: one day at a time, just the pick and hit or miss.
const past = (b, title, none, back) => {
  const days = [...new Set(b.picks.map(x => x.date))].sort(), at = days.includes(hday) ? hday : days.at(-1), i = days.indexOf(at), l = b.picks.filter(x => x.date === at), n = l.filter(x => x.win != null);
  const go = (d, ic, label) => `<button class="btn round" ${d ? `data-hday="${d}"` : 'disabled'} aria-label="${label}">${icon(ic)}</button>`;
  return page(title, '', days.length ? `<p class="rec"><span class="muted">All time</span>${tally(b)}</p>
  <div class="hnav">${go(days[i - 1], 'prev', 'Earlier day')}<select id="hday" aria-label="Date">${[...days].reverse().map(d => `<option value="${d}"${d === at ? ' selected' : ''}>${dlong(d)}</option>`).join('')}</select>${go(days[i + 1], 'next', 'Later day')}</div>
  <section class="card"><div class="row-head"><h2>${dshort(at)}</h2><b class="mono">${n.filter(x => x.win).length}/${n.length} hit</b></div><ul class="legs">${l.map(x => `<li><span><b>${esc(x.name)}</b> ${bet(x, 1)}</span><span class="tag ${x.void ? 'none' : x.win ? 'strong' : 'avoid'}">${x.void ? 'Void' : x.win ? 'Hit' : 'Miss'}</span></li>`).join('')}</ul></section>` : empty('No history yet', none), back);
};
const topPick = r => ({ p: P.get(r.id), ev: P.get(r.id).locked?.[r.cat] ?? P.get(r.id).props[r.cat] });
const topPicks = () => [...S.picks.top.map(topPick), ...posted()];
// The Strong picks of the day: the likeliest ones that are not Best Bets. A started game's picks stay as they were last shown.
const strongPicks = () => { const l = (S.strong?.today ?? []).filter(x => P.has(x.id)); return `<section class="strongs" aria-labelledby="h-strong"><div class="page"><h2 id="h-strong">Strong picks</h2><p>High chance, but not quite a Best Bet.</p>
  <p class="more top"><a class="btn" href="#stronghistory">Strong picks history</a></p>
  ${l.length ? `<div class="spicks">${l.map(x => { const p = P.get(x.id); return `<a class="spick" href="${solo(p, p.props[x.cat] ? x.cat : '')}">${face(p, 56)}<span class="sp-t"><span class="nm">${esc(p.name)}</span><b>${bet(x, 1)}</b><small>${vs(p)}${x.begun ? ' · Started' : ''}</small></span><span class="sp-n"><b class="mono">${Math.round(x.chance * 100)}%</b><small class="mono">${x.h}/${x.n}</small></span></a>`; }).join('')}</div>` : '<p>None right now. We check again as lines come in.</p>'}
  <p class="more"><a class="btn" href="#finder">See all in Prop finder</a></p></div></section>`; };
const alertIcon = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 22.500 21h-21z" fill="#FFC21A" stroke="#7A5200" stroke-width="1.500" stroke-linejoin="round"/><path d="M12 9.500v5.500M12 17.700v.6" stroke="#3A2700" stroke-width="2.200" stroke-linecap="round"/></svg>';
// A yellow warning only when it is our own call, or when outside picks like it and we do not.
const cautions = ev => (ev.verdict === 'best' && ev.warning ? `<span class="cautions"><span class="caution">${alertIcon}${esc(ev.warning)}</span></span>` : '');
const sparkle = '<span class="twinkles" aria-hidden="true">' + '<i></i>'.repeat(9) + '</span>';
function snap({ p, ev, got }, copy, star) {
  return `<a class="snap ${star ? 'lucky ' : ''}${(got && outcome(got)) ?? (ev.verdict === 'best' ? 'top' : '')}" href="${solo(p)}" ${copy ? 'aria-hidden="true" tabindex="-1"' : ''}><span class="shotbox" style="${ink(team(p))}"><span class="ghost" aria-hidden="true">${crest(team(p))}</span><span class="photo">${bigFace(p)}</span>${star ? `${sparkle}<span class="pickstar">Top chance</span>` : ''}</span>
  <span class="slip"><span class="who"><span class="nm">${esc(p.name)}</span><small>${vs(p)}</small></span><b>${bet(ev, 1)}</b><span class="meta">${tag(ev.verdict)}<span><span class="mono">${ev.lineup?.lift ? `${ev.lineup.h}/${ev.lineup.n}` : `${ev.h10}/${ev.n10}`}</span> ${ev.lineup?.lift ? 'this lineup' : 'lately'}</span></span>${cautions(ev)}${moved(p, ev) ? `<small class="now">${moved(p, ev)}</small>` : ''}${badge(got)}</span></a>`;
}
// The reel drifts by itself. Drag, swipe, scroll or use the arrows and it follows you, then drifts on.
let R = null;
function mountBelt() {
  mountBelt.w = innerWidth; const el = $('.belt'); if (!el) return void (R = null);
  const track = el.firstElementChild, one = [...track.children].filter(x => !x.dataset.copy), wide = one.length * (one[0].offsetWidth + parseFloat(getComputedStyle(one[0]).marginRight)); track.replaceChildren(...one);
  // They stay still whenever they all fit, shrinking a little if needed.
  const each = Math.min(292, (el.clientWidth - 48) / one.length - 24), fits = wide <= el.clientWidth + 1 || each >= 215; el.style.setProperty('--w', each + 'px'); el.classList.toggle('still', fits); $('.pan').hidden = fits; if (fits) return void (R = null);
  const reps = Math.ceil((el.clientWidth + wide) / wide); for (let i = 1; i < reps * 2; i++) for (const x of one) { const c = x.cloneNode(true); c.dataset.copy = 1; c.tabIndex = -1; c.setAttribute('aria-hidden', 'true'); track.append(c); }
  const half = track.scrollWidth / 2, me = R = { el, half, x: half, rest: 0, v: 0, at: performance.now(), grab: null, moved: 0 };
  el.scrollLeft = half;
  el.addEventListener('scroll', () => { const x = el.scrollLeft; if (Math.abs(x - me.x) > 2) { me.x = x; if (!me.grab) me.rest = Math.max(me.rest, performance.now() + 1800); } if (!me.glide) wrap(me); });
  el.addEventListener('touchstart', () => { me.rest = 1e15; me.glide = 0; }, { passive: true });
  for (const k of ['touchend', 'touchcancel']) el.addEventListener(k, () => { me.rest = performance.now() + 1800; });
  el.addEventListener('dragstart', e => e.preventDefault());
  el.addEventListener('pointerdown', e => { me.moved = 0; if (e.pointerType !== 'mouse' || e.button) return; me.grab = { x: e.clientX, t: e.timeStamp }; me.v = 0; });
  el.addEventListener('click', e => { if (me.moved > 6) e.preventDefault(); }, true);
  requestAnimationFrame(drift);
}
function wrap(b) { if (b.half <= b.el.clientWidth) return; const d = b.x > b.half + 300 ? -b.half : b.x < 200 ? b.half : 0; if (d) { b.x += d; b.el.scrollLeft = b.x; } }
function drift(t) {
  const b = R; if (!b?.el.isConnected) return; const dt = Math.min(50, t - b.at); b.at = t;
  if (!b.grab) {
    if (Math.abs(b.v) > .02) { b.x += b.v * dt; b.v *= .95 ** (dt / 16); b.rest = t + 1200; b.el.scrollLeft = b.x; }
    else if (b.glide && Math.abs(b.glide) > .5) { const d = b.glide * Math.min(1, dt / 110); b.glide -= d; b.x += d; b.rest = t + 2500; b.el.scrollLeft = b.x; }
    else { b.glide = 0; if (!paused && !calm.matches && t > b.rest && !b.el.matches(':hover,:focus-within')) { b.x += dt * .05; b.el.scrollLeft = b.x; } }
    wrap(b);
  }
  requestAnimationFrame(drift);
}
addEventListener('pointermove', e => { const b = R; if (!b?.grab) return; const dx = e.clientX - b.grab.x; b.moved += Math.abs(dx); b.v = -dx / Math.max(1, e.timeStamp - b.grab.t); b.grab = { x: e.clientX, t: e.timeStamp }; b.x -= dx; b.el.scrollLeft = b.x; wrap(b); b.el.classList.add('held'); });
for (const k of ['pointerup', 'pointercancel']) addEventListener(k, e => { const b = R; if (!b?.grab) return; if (e.timeStamp - b.grab.t > 80) b.v = 0; b.grab = null; b.el.classList.remove('held'); });
/* ---------- matchup: the player hero and its prop wheel ---------- */
const WORD = { best: 'Best bet', strong: 'Strong lean', consider: 'Lean', avoid: 'Avoid', none: 'No play' };
const BADGE = VERDICT;
const MEANS = { best: 'Best chance', strong: 'High chance', consider: 'Consider', avoid: 'Low chance' };
const key = () => `<div class="key">${Object.entries(MEANS).map(([v, m]) => `<span class="kv ${v}"><b>${VERDICT[v]}</b>${m}</span>`).join('')}</div>`;
const how = x => `<span class="tag ${x.void ? 'none' : x.win ? 'strong' : 'avoid'}">${x.void ? 'Void' : x.win ? 'Won' : 'Lost'}</span>`;
const byDay = (l, body) => [...new Set(l.map(x => x.date))].map((d, i) => { const day = l.filter(x => x.date === d), n = day.filter(x => x.win != null); return `<details${i ? '' : ' open'}><summary>${dshort(d)}<span class="mono small">${n.filter(x => x.win).length}/${n.length} hit</span></summary>${body(day)}</details>`; }).join('');
const legList = x => `<ul class="legs">${x.legs.map(g => `<li><span><b>${esc(g.name)}</b> ${bet(g, 1)}<small class="muted">${g.team} ${g.home ? 'vs' : 'at'} ${g.opp}</small></span>${g.win == null && !g.void ? g.tier === 'none' ? `<span class="tag none">${Math.round(g.chance * 100)}%</span>` : tag(g.tier) : `<span class="tag ${g.void ? 'none' : g.win ? 'strong' : 'avoid'}">${g.void ? 'Void' : `${g.win ? 'Hit' : 'Miss'} ${g.result}`}</span>`}</li>`).join('')}</ul>`;
// Build your own: a leg is "player:prop:side". Without a side it takes the one we lean to.
const legOf = k => { const [id, cat, side] = k.split(':'), p = P.get(id), e = p?.props[cat]; return e ? { p, k, ev: takeSide(e, side, p.markets[cat]) } : null; };
const inLegs = (id, cat, side) => legs.some(k => { const [i, c] = k.split(':'); return i === id && c === cat && (!side || legOf(k)?.ev.side === side); });
const LEVEL = { strong: 'Strong', good: 'Good', consider: 'Consider', bad: 'Bad', avoid: 'Avoid' };
const myParlay = l => {
  const started = l.filter(x => G.get(x.p.gameId)?.state !== 'pre'), a = started.length ? { level: 'avoid', why: [{ t: 'bad', s: `${started.map(x => x.p.name).join(' and ')}: the game has already started.` }] } : rateParlay(full(l));
  return `<section class="card mine"><div class="row-head"><h3>Your parlay</h3>${l.length ? '<button class="btn" data-clear>Clear all</button>' : ''}</div>
  <div class="meter" role="img" aria-label="${a ? `Rating: ${LEVEL[a.level]}` : 'Not rated yet'}">${SCALE.map(x => `<span class="${x}${a?.level === x ? ' on' : ''}">${LEVEL[x]}</span>`).join('')}</div>
  <p class="sr" role="status">${a ? `Your parlay is rated ${LEVEL[a.level]}` : ''}</p>
  ${a ? `<ul class="li">${a.why.map(note).join('')}</ul>${be(a)}` : `<p class="muted">${l.length ? 'Add one more prop to get a rating.' : 'Pick at least two props to get a rating.'}</p>`}
  ${l.map(({ p, ev, k }) => `<div class="leg">${face(p, 56)}<a href="${href(p, ev.cat)}"><h3>${esc(p.name)}</h3><p class="small">${bet(ev, 1)} <span class="muted">${vs(p)}</span></p></a><button class="btn round" data-drop="${k}" aria-label="Remove ${esc(p.name)} ${bet(ev, 1)}">${icon('no')}</button></div>`).join('')}</section>`;
};
const picker = () => {
  const q = pk.q.toLowerCase().trim(), rank = { best: 0, strong: 1, consider: 2, none: 3, avoid: 4 }, live = S.games.filter(g => g.state === 'pre');
  const all = S.players.filter(p => G.get(p.gameId)?.state === 'pre' && (!pk.game || p.gameId === pk.game) && (!q || [p.name, p.team, team(p).full].some(x => x.toLowerCase().includes(q)))).flatMap(p => Object.values(p.props).filter(e => e.line != null && (!pk.cat || e.cat === pk.cat)).map(ev => ({ p, ev }))).sort((a, b) => rank[a.ev.verdict] - rank[b.ev.verdict] || (b.ev.chance ?? 0) - (a.ev.chance ?? 0));
  const opt = (v, t, now) => `<option value="${v}"${v === now ? ' selected' : ''}>${t}</option>`;
  const side = (p, ev, d) => { const on = inLegs(p.id, ev.cat, d); return `<button class="chip" data-pick="${p.id}:${ev.cat}:${d}" aria-pressed="${on}" aria-label="${esc(p.name)} ${d} ${ev.line} ${CATS[ev.cat].label}">${d === 'over' ? 'Over' : 'Under'}</button>`; };
  return `<section class="card picker"><h3>Choose props</h3>${live.length ? `<div class="pfilters"><input id="pq" type="search" placeholder="Search player or team" aria-label="Search player or team" value="${esc(pk.q)}"><select id="pgame" aria-label="Game">${opt('', 'All games', pk.game)}${live.map(g => opt(g.id, `${g.away.abbr} @ ${g.home.abbr}`, pk.game)).join('')}</select><select id="pcat" aria-label="Prop">${opt('', 'All props', pk.cat)}${Object.keys(CATS).map(c => opt(c, CATS[c].label, pk.cat)).join('')}</select></div>
  ${all.slice(0, pk.n).map(({ p, ev }) => `<div class="leg prow">${face(p, 56)}<a href="${href(p, ev.cat)}"><h3>${esc(p.name)}</h3><p class="small"><b>${ev.line} ${CATS[ev.cat].short}</b> <span class="muted">${vs(p)}</span></p><span class="tag ${ev.verdict}">${call(ev)}</span></a><div class="ou">${side(p, ev, 'over')}${side(p, ev, 'under')}</div></div>`).join('') || empty('No props match', 'Try another player, game or prop.')}
  ${all.length > pk.n ? '<button class="btn" data-pmore>Show more</button>' : ''}` : empty("Today's games have all started", 'You can build a parlay again when the next games open.')}</section>`;
};
const tally = t => `<b class="mono">${t.won}–${t.lost}</b>`;
const RANK = { best: 0, strong: 1, consider: 2, avoid: 3, none: 4 }, calm = matchMedia('(prefers-reduced-motion:reduce)'), mod = (a, n) => ((a % n) + n) % n;
// Both teams in turn, busiest players first.
const lineup = g => { const by = [g.away, g.home].map(t => S.players.filter(p => p.gameId === g.id && p.teamId === t.id && Object.keys(p.props).length).sort((a, b) => avg(b.log.slice(0, 10).map(x => x.min)) - avg(a.log.slice(0, 10).map(x => x.min)))); return Array.from({ length: Math.max(by[0].length, by[1].length) }, (_, i) => [by[0][i], by[1][i]]).flat().filter(Boolean); };
const topProp = p => Object.values(p.props).sort((a, b) => RANK[a.verdict] - RANK[b.verdict] || b.edge - a.edge)[0];
const last = p => p.name.split(' ').slice(1).join(' ') || p.name;
const POS = { G: 'Guard', F: 'Forward', C: 'Center' };
const SEQ = ['PTS', 'REB', 'AST', '3PM', 'STL', 'BLK', 'PR', 'PA', 'RA', 'PRA'], short3 = c => (c === 'PRA' ? 'P+R+A' : LINES[c].short);
const lined = p => SEQ.filter(c => p.markets[c]), ratingOf = (p, c) => p.props[c]?.verdict ?? 'none';
// The rating in plain words, e.g. "Strong over", "Lean under", "Avoid over".
const call = ev => (!ev ? 'Not rated' : { best: `Best ${ev.side}`, strong: `Strong ${ev.side}`, consider: `Lean ${ev.side}`, avoid: `Avoid ${ev.side}`, none: 'No play' }[ev.verdict]);
const sideOf = (p, c) => (RANK[ratingOf(p, c)] < 3 ? p.props[c].side : 'over');
// Results for one stat, newest first. A game with a missing number is left out, never guessed.
const results = (p, c) => p.log.map(x => ({ x, v: stat(x, c) })).filter(r => Number.isFinite(r.v));
const hitsIn = (p, c, side) => { const l = results(p, c).slice(0, 10); return { n: l.length, h: l.filter(r => grade(r.v, p.markets[c].line, side) === 'hit').length }; };
const heroHTML = g => (lineup(g).length ? `<section class="pour" data-game="${g.id}" aria-label="Players and their props"><div class="up"><a class="btn" href="#game-${g.id}">${icon('prev')}${esc(g.away.name)} at ${esc(g.home.name)}</a></div><div class="well"><span class="halo" aria-hidden="true"></span><div class="wheel" aria-hidden="true"></div>
  <div class="cup" aria-hidden="true"></div><h2 class="name"></h2><span class="grab" aria-hidden="true"></span><div class="fan" role="group" aria-label="Props"></div><div class="say"></div><div class="buy"></div>
  <button class="btn round nav l" data-turn="-1" aria-label="Previous player">${icon('prev')}</button><button class="btn round nav r" data-turn="1" aria-label="Next player">${icon('next')}</button></div><div class="shelf" role="group" aria-label="Prop shortcuts"></div></section>` : '');
let W = null, D = null, touch = false;
function mountWheel() {
  const el = $('.pour'); if (!el) return void (W = null);
  const id = el.dataset.game; W = { el, id, list: lineup(G.get(id)), cur: null, open: false, hot: null, since: 0 };
  show(1, true); if (calm.matches || D) fan(true, true); else setTimeout(() => W?.el === el && fan(true), 60);
  el.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') aim(e); });
  el.addEventListener('pointerleave', () => D || heat(null));
  el.addEventListener('focusin', e => { const c = e.target.dataset?.prop; if (c && e.target.matches(':focus-visible')) heat(c); });
  el.addEventListener('focusout', e => { if (e.target.dataset?.prop && !e.relatedTarget?.dataset?.prop && !D && !el.matches(':hover')) heat(null); });
  el.addEventListener('click', e => {
    const c = e.target.closest('[data-prop]')?.dataset.prop; if (c) return deep(c);
    if (e.target.closest('.nav,a')) return;
    const a = aimed(e); if (a && a.d < W.geo.R + 8 && (!touch || a.d > W.geo.r)) deep(a.c);
  });
}
// A full ring of equal slices round the player; the first slice is centred at the top, like a weapon wheel.
const ring = (w, h) => { const R = Math.min(w >= 760 ? Math.min(330, w / 2 - 195, h / 2 - 10) : 196, w / 2 - 7); return { R, r: R * (w >= 760 ? .62 : .54), cy: w >= 760 ? h / 2 : 86 + R }; };
function slice(R, r, a, b) { const q = (k, t) => `${(Math.sin(t) * k).toFixed(2)} ${(-Math.cos(t) * k).toFixed(2)}`, big = +(b - a > Math.PI); return b - a > 6.28 ? `M0 ${-R}A${R} ${R} 0 1 1 -.01 ${-R}ZM0 ${-r}A${r} ${r} 0 1 0 .01 ${-r}Z` : `M${q(R, a)}A${R} ${R} 0 ${big} 1 ${q(R, b)}L${q(r, b)}A${r} ${r} 0 ${big} 0 ${q(r, a)}Z`; }
function size() {
  if (!W?.el.isConnected) return; const well = $('.well', W.el), cards = [...W.el.querySelectorAll('.sc')], n = cards.length, g = W.geo = { ...ring(well.clientWidth, well.clientHeight), n }, step = 2 * Math.PI / n, mid = (g.R + g.r) / 2, S2 = g.R + 6;
  well.style.setProperty('--r', g.r + 'px'); well.style.setProperty('--cy', g.cy + 'px');
  $('.wheel', W.el).innerHTML = `<svg viewBox="${-S2} ${-S2} ${S2 * 2} ${S2 * 2}" width="${S2 * 2}" height="${S2 * 2}"><defs><linearGradient id="lit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6FC4E4"/><stop offset="1" stop-color="#CBE9F4"/></linearGradient><linearGradient id="au" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#D4F24A"/><stop offset="1" stop-color="#F5CB3C"/></linearGradient></defs>${cards.map((c, i) => { const a = (i - .5) * step, b = a + step, pad = n > 1 ? 2.5 / g.R : 0; return `<g class="seg ${c.classList[1]}" data-seg="${c.dataset.prop}"><path class="sl" fill-rule="evenodd" d="${slice(g.R, g.r, a + pad, b - pad)}"/><path class="rim" fill-rule="evenodd" d="${slice(g.R + 5, g.R - 2, a + pad, b - pad)}"/></g>`; }).join('')}</svg>`;
  cards.forEach((c, i) => { c.style.cssText = `--x:${(Math.sin(i * step) * mid).toFixed(1)}px;--y:${(-Math.cos(i * step) * mid).toFixed(1)}px`; });
}
// Which slice the pointer is aiming at. Only the direction counts, so you never have to reach the slice itself.
function aimed(e) { const b = $('.well', W.el).getBoundingClientRect(), g = W.geo, x = e.clientX - b.x - b.width / 2, y = e.clientY - b.y - g.cy, d = Math.hypot(x, y); return d < g.r * .55 || d > g.R * 1.35 ? null : { d, c: W.el.querySelectorAll('.sc')[mod(Math.round(Math.atan2(x, -y) / (2 * Math.PI / g.n)), g.n)]?.dataset.prop }; }
function fan(on, still) {
  if (W.open === on) return; W.open = on; if (on) W.since = still ? 0 : performance.now();
  W.el.classList.toggle('open', on); W.el.querySelectorAll('.sc').forEach(c => { c.tabIndex = on ? 0 : -1; });
  if (!on) heat(null);
}
function heat(c) {
  if (!W || W.hot === c) return; W.hot = c; const p = W.list[W.cur];
  $('.fan', W.el).classList.toggle('aimed', !!c);
  W.el.querySelectorAll('[data-prop],[data-seg]').forEach(x => x.classList.toggle('hot', (x.dataset.prop ?? x.dataset.seg) === c));
  write(c ? `${short3(c)} ${p.markets[c].line}` : last(p));
}
function aim(e) {
  if (!W?.open || D) return; const chip = e.target.closest('.shelf [data-prop]'); if (chip) return heat(chip.dataset.prop);
  if (e.target.closest('.shelf,.nav,.buy a')) return heat(null); if (performance.now() - W.since < 200) return;
  heat(aimed(e)?.c ?? null);
}
function turn(d) { show(d, false, mod(W.cur + d, W.list.length)); }
function write(w, dir) {
  const n = $('.name', W.el); n.style.setProperty('--n', Math.max(6, w.length));
  n.innerHTML = [...w].map(c => `<span aria-hidden="true">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('');
  if (dir) [...n.children].forEach((s, j) => s.animate([{ transform: `translate(${dir * 60}%,70%) rotate(${dir * 24}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 760, delay: 120 + (dir > 0 ? j : w.length - 1 - j) * 38, easing: 'cubic-bezier(.2,1.35,.35,1)', fill: 'backwards' }));
}
function show(dir, still, to = spot[W.id] ?? 0) {
  const i = W.cur = spot[W.id] = to % W.list.length, p = W.list[i], ev = topProp(p), l10 = p.log.slice(0, 10), { el } = W, q = x => $(x, el), quiet = still || calm.matches;
  el.style.cssText = ink(team(p)); W.hot = null;
  q('.halo').innerHTML = crest(team(p));
  const cup = q('.cup'), old = cup.lastElementChild; [...cup.children].slice(0, -1).forEach(x => x.remove());
  cup.insertAdjacentHTML('beforeend', `<div class="fill${quiet ? '' : ' rise'}">${bigFace(p)}</div>`);
  if (old) { if (quiet) old.remove(); else { old.className = 'fill drain'; setTimeout(() => old.remove(), 1000); } }
  if (location.hash.startsWith('#player-') && !D) history.replaceState(null, '', '#player-' + p.id);
  q('.say').innerHTML = `<b>${esc(team(p).full)}</b><span>${p.num ? `#${esc(p.num)}, ` : ''}${esc(POS[p.pos] ?? p.pos)}${p.injury ? `, ${esc(p.injury.status)}` : ''}</span><span><i class="mono">${f1(avg(l10.map(x => x.pts)))}</i> points, <i class="mono">${f1(avg(l10.map(x => x.min)))}</i> minutes lately</span>`;
  q('.buy').innerHTML = `${tag(ev.verdict)}<b>${ev.verdict === 'none' ? 'No play stands out' : ev.verdict === 'avoid' ? `Avoid the ${ev.side}, ${ev.line} ${CATS[ev.cat].short}` : bet(ev, 1)}</b><a class="btn cta" href="${href(p, ev.cat)}">Full analysis</a>`;
  q('.fan').innerHTML = lined(p).map(c => { const side = sideOf(p, c), r = hitsIn(p, c, side); return `<button class="sc ${ratingOf(p, c)}" data-prop="${c}" tabindex="${W.open ? 0 : -1}" aria-label="${LINES[c].label}, line ${p.markets[c].line}, ${side} in ${r.h} of the last ${r.n}. ${call(p.props[c])}"><b>${short3(c)}</b><span class="mono ln">${side === 'over' ? 'O' : 'U'} ${p.markets[c].line}</span><small class="mono">${r.h}/${r.n}</small></button>`; }).join('');
  q('.shelf').innerHTML = lined(p).map(c => `<button class="chip" data-prop="${c}" aria-label="${LINES[c].label} ${p.markets[c].line}, ${call(p.props[c])}"><span class="dot ${ratingOf(p, c)}"></span>${short3(c)} <span class="mono">${p.markets[c].line}</span></button>`).join('');
  q('.fan').classList.remove('aimed'); size();
  q('.name').setAttribute('aria-label', p.name); write(last(p), quiet ? 0 : dir);
}
addEventListener('resize', () => { size(); if (innerWidth !== mountBelt.w) mountBelt(); });

/* ---------- last 10 games screen ---------- */
const mark = { hit: 'ok', miss: 'no' };
function streak(l, line, side) { const g = l.map(r => grade(r.v, line, side)), k = g[0], n = g.findIndex(x => x !== k); const c = n < 0 ? g.length : n; return `${c} ${{ hit: c > 1 ? 'hits' : 'hit', miss: c > 1 ? 'misses' : 'miss', push: c > 1 ? 'pushes' : 'push' }[k]}`; }
function panel() {
  const { p, c, side } = D, base = p.markets[c].line, line = custom[p.id + c] ?? base, moved = line !== base, full = results(p, c), all = full.filter(r => fits(p, r.x)), l = all.slice(0, view.n), g = l.map(r => grade(r.v, line, side)), h = g.filter(x => x === 'hit').length, pu = g.filter(x => x === 'push').length, max = drag?.max ?? (Math.max(...l.map(r => r.v), line, base) * 1.15 || 1), ev = moved && CATS[c] ? evaluate(engineP(p), c, { line }) : p.props[c];
  const html = `<div class="tabs2" role="tablist" aria-label="Stats">${lined(p).map(x => `<button role="tab" data-tab="${x}" aria-selected="${x === c}" tabindex="${x === c ? 0 : -1}"><span class="dot ${ratingOf(p, x)}"></span>${short3(x)}</button>`).join('')}</div>
  <div class="p-head"><div><h3>${LINES[c].label}: ${view.n > 20 ? `${l.length} games` : `last ${l.length} games`}</h3><p class="small muted sub2">${ev ? `<span class="tag ${ev.verdict}">${call(ev)}</span>` : 'Not rated.'}${ev?.chance == null ? '' : ` <b class="mono">${Math.round((side === ev.lean ? ev.chance : 1 - ev.chance) * 100)}%</b> chance.`}${moved ? ` Listed line is ${base}.` : ''}</p></div><div class="mv" role="group" aria-label="Move the line"><button class="btn round" data-move="-1" aria-label="Lower the line">–</button><input class="num" id="mv" inputmode="decimal" aria-label="Line" value="${line}"><button class="btn round" data-move="1" aria-label="Raise the line">+</button>${moved ? '<button class="btn" data-move="0">Reset</button>' : ''}</div><div class="sw" role="group" aria-label="Side">${['over', 'under'].map(x => `<button data-side="${x}" aria-pressed="${x === side}">${x === 'over' ? 'Over' : 'Under'} <span class="mono">${line}</span></button>`).join('')}</div></div>
  <div class="spans" role="group" aria-label="Games to show">${[[5, 'L5'], [10, 'L10'], [20, 'L20'], [99, 'Season']].map(([n, t]) => { const a = all.slice(0, n), k = a.filter(r => grade(r.v, line, side) === 'hit').length; return `<button data-span="${n}" aria-pressed="${view.n === n}"><small>${t}</small><b class="${!a.length ? '' : k / a.length >= .55 ? 'good' : k / a.length <= .4 ? 'poor' : ''}">${a.length ? Math.round(k / a.length * 100) + '%' : '–'}</b></button>`; }).join('')}</div>
  ${l.length ? `<div class="g10${l.length > 12 ? ' many' : ''}" style="--n:${l.length}"><div class="plot">${l.map((r, i) => `<div class="col"><i class="${g[i]}" style="height:${r.v / max * 100}%"><b>${r.v}</b></i></div>`).reverse().join('')}<div class="rule" data-max="${max}" role="slider" tabindex="0" aria-label="Drag to move the line" aria-orientation="vertical" aria-valuemin="0.5" aria-valuemax="${Math.max(line, Math.floor(max) - .5)}" aria-valuenow="${line}" style="bottom:${line / max * 100}%"><em>${line}</em></div></div>
  <ol class="legend10">${l.map((r, i) => `<li aria-label="${dshort(r.x.date)} ${r.x.home ? 'vs' : 'at'} ${esc(r.x.opp)}: ${r.v}, ${g[i]}"><span class="mk ${g[i]}">${g[i] === 'push' ? '–' : icon(mark[g[i]], 16)}</span><span>${r.x.home ? '' : '<small>at</small> '}${esc(r.x.opp)}</span><small>${dshort(r.x.date)}</small></li>`).reverse().join('')}</ol></div>
  <dl class="facts"><div><dt>Hit rate</dt><dd>${h} of ${l.length}</dd><span class="small muted">${Math.round(h / l.length * 100)}%${pu ? `, ${pu} push${pu > 1 ? 'es' : ''}` : ''}</span></div><div><dt>Average</dt><dd>${f1(avg(l.map(r => r.v)))}</dd><span class="small muted">line ${line}</span></div><div><dt>Current streak</dt><dd>${streak(all, line, side)}</dd><span class="small muted">for the ${side}</span></div></dl>` : '<p class="muted">No games match this filter.</p>'}
  <div class="wh" role="group" aria-label="Only games where">${wheres(p).map(([k, t]) => `<button data-where="${esc(k)}" aria-pressed="${view.w === k}">${esc(t)}</button>`).join('')}</div>
  ${CATS[c] ? guideList(p, c, ev) : ''}
  ${CATS[c] ? `<p><a class="lk" href="${href(p, c)}">Full analysis of ${CATS[c].label.toLowerCase()}</a></p>` : ''}`;
  if (!drag) return void ($('.panel', D.el).innerHTML = html);
  // While the line is being dragged it must stay the same element, so only what changed is swapped.
  const t = document.createElement('template'), now = $('.panel', D.el); t.innerHTML = html;
  for (const q of ['.p-head', '.spans', '.legend10', '.facts', '.guides']) { const a = now.querySelector(q), b = t.content.querySelector(q); if (a && b) a.replaceWith(b); }
  now.querySelectorAll('.col i').forEach((x, i) => { x.className = g[l.length - 1 - i]; });
}
// Drag either chart's line up or down. It snaps to half numbers, as sportsbook lines do.
let drag = null;
document.addEventListener('pointerdown', e => {
  const el = e.target.closest?.('.rule,.thr'); if (!el || e.button) return;
  e.preventDefault(); el.setPointerCapture(e.pointerId); el.focus({ preventScroll: true });
  const r = el.parentElement.getBoundingClientRect(); drag = { el, max: +el.dataset.max, bottom: r.bottom, h: r.height, off: e.clientY - (el.getBoundingClientRect().top + 1), n: null }; el.classList.add('held', 'ptr'); document.documentElement.classList.add('dragging');
});
document.addEventListener('pointermove', e => {
  if (!drag) return;
  const top = Math.floor(drag.max) - .5, n = Math.max(.5, Math.min(Math.max(.5, top), Math.round((drag.bottom - e.clientY + drag.off) / drag.h * drag.max - .5) + .5)); if (n === drag.n) return;
  drag.n = n; drag.el.style.bottom = n / drag.max * 100 + '%'; drag.el.setAttribute('aria-valuenow', n); drag.el.firstElementChild.textContent = n;
  if (D) moveLine(n); else drag.el.parentElement.querySelectorAll('.bar').forEach(b => { b.firstElementChild.className = +b.querySelector('b').textContent > n ? 'hit' : 'miss'; });
});
const drop = () => { if (!drag) return; const { n, el } = drag; drag = null; el.classList.remove('held'); document.documentElement.classList.remove('dragging'); if (n == null) return; if (D) { panel(); const k = $('.rule', D.el); k?.classList.add('ptr'); k?.focus({ preventScroll: true }); } else setLine(n); };
document.addEventListener('keydown', e => e.target.classList?.remove('ptr'), true);
document.addEventListener('pointerup', drop); document.addEventListener('pointercancel', drop);
function setLine(n) { const [, id, cat] = location.hash.split('-'); custom[id + cat] = n; render(1); $('.thr')?.focus({ preventScroll: true }); }
document.addEventListener('keydown', e => {
  const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (!d || !e.target.matches?.('.rule,.thr')) return;
  e.preventDefault(); e.stopImmediatePropagation(); const n = Math.max(.5, +e.target.getAttribute('aria-valuenow') + d); if (D) { moveLine(n); $('.rule', D.el).focus({ preventScroll: true }); } else setLine(n);
}, true);
const cardFor = c => $(`.sc[data-prop="${c}"]`);
const inset = r => `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 26px)`;
const flight = (from, to) => `translate(${from.x - to.x}px,${from.y - to.y}px) scale(${from.width / to.width})`;
// Filters for the chart: where the game was, who it was against, rest, and which teammate sat out.
const wheres = p => [['all', 'All games'], ['home', 'Home'], ['away', 'Away'], ...(p.log.some(x => x.opp === p.opp.abbr) ? [['opp', `vs ${p.opp.abbr}`]] : []), ...(p.log.some((x, i) => b2b(p, i)) ? [['b2b', 'Back-to-back']] : []), ...(p.mates ?? []).map((m, i) => ['no' + i, `Without ${m.name.split(' ').slice(1).join(' ') || m.name}`])];
const b2b = (p, i) => p.log[i + 1] && Date.parse(p.log[i].date) - Date.parse(p.log[i + 1].date) === 864e5;
const fits = (p, x) => { const w = view.w; return w === 'all' || (w === 'home' ? !!x.home : w === 'away' ? !x.home : w === 'opp' ? x.opp === p.opp.abbr : w === 'b2b' ? b2b(p, p.log.indexOf(x)) : p.mates?.[+w.slice(2)]?.out.includes(x.id)); };
function deep(c) {
  if (D) return; view = { n: 10, w: 'all' }; fan(true, true); heat(c); const p = W.list[W.cur], t = team(p), g = G.get(p.gameId), box = cardFor(c).getBoundingClientRect(), cup = $('.cup', W.el).getBoundingClientRect();
  const el = document.createElement('div'); el.className = 'deep'; el.style.cssText = ink(t); el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', `${p.name}, last 10 games`);
  el.innerHTML = `<div class="ground"></div><div class="deep-in"><button class="btn back">${icon('prev')}Back</button><div class="star"><span class="halo" aria-hidden="true">${crest(t)}</span><div class="shot2" aria-hidden="true">${bigFace(p)}</div><div class="who2"><h2 class="display">${esc(p.name)}</h2><p>${esc(t.full)}, ${p.home ? 'vs' : 'at'} ${esc(p.home ? g.away.name : g.home.name)}</p></div></div><section class="panel"></section></div>`;
  D = { el, p, c, side: sideOf(p, c), id: W.id }; document.body.append(el); panel(); document.documentElement.classList.add('locked');
  for (const x of document.body.children) if (x !== el && x.tagName !== 'SCRIPT') x.inert = true;
  W.el.classList.add('away'); $('.back', el).focus({ preventScroll: true });
  if (calm.matches) return;
  const o = { duration: 600, easing: 'cubic-bezier(.3,.9,.25,1)', fill: 'backwards' }, shot = $('.shot2', el);
  $('.ground', el).animate([{ clipPath: inset(box) }, { clipPath: 'inset(0 0 0 0 round 0)' }], o); shot.animate([{ transform: flight(cup, shot.getBoundingClientRect()) }, { transform: 'none' }], o);
  for (const x of ['.panel', '.who2', '.back', '.star .halo']) $(x, el).animate([{ opacity: 0, transform: x === '.panel' ? 'translateY(30px)' : 'none' }, {}], { ...o, duration: 380, delay: 220 });
}
function leave(now) {
  const d = D; if (!d || d.going) return; d.going = true; const { el, c } = d;
  const end = () => { el.remove(); D = null; if (location.hash.split('-').length > 2 && location.hash.startsWith('#player-')) history.replaceState(null, '', location.hash.split('-').slice(0, 2).join('-')); document.documentElement.classList.remove('locked'); for (const x of document.body.children) x.inert = false; if (!W?.el.isConnected) return; W.el.classList.remove('away'); fan(true, true); if (!now) { cardFor(c)?.focus({ preventScroll: true }); heat(touch ? null : c); } };
  const card = W?.el.isConnected && cardFor(c); if (now || calm.matches || !card) return end();
  el.scrollTop = 0; const o = { duration: 450, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }, shot = $('.shot2', el);
  for (const x of ['.panel', '.who2', '.back', '.star .halo']) $(x, el).animate([{}, { opacity: 0 }], { ...o, duration: 160 });
  shot.animate([{ transform: 'none' }, { transform: flight($('.cup', W.el).getBoundingClientRect(), shot.getBoundingClientRect()) }], o);
  $('.ground', el).animate([{ clipPath: 'inset(0 0 0 0 round 0)' }, { clipPath: inset(card.getBoundingClientRect()) }], o).finished.then(end, end);
}
document.addEventListener('click', e => {
  if (!D || !D.el.contains(e.target)) return; const b = e.target.closest('button,a'); if (!b) return;
  if (b.matches('.back')) return leave(); if (b.matches('a')) return leave(true);
  const { tab, side, move, span, where } = b.dataset;
  if (span || where) { if (span) view.n = +span; else view.w = where; panel(); return $(span ? `[data-span="${span}"]` : `[data-where="${CSS.escape(where)}"]`, D.el)?.focus({ preventScroll: true }); }
  if (move) { moveLine(+move ? (custom[D.p.id + D.c] ?? D.p.markets[D.c].line) + +move : null); return $(`[data-move="${move}"]`, D.el)?.focus({ preventScroll: true }); }
  if (tab) { D.c = tab; D.side = sideOf(D.p, tab); } else if (side) D.side = side; else return;
  panel(); $(tab ? `[data-tab="${tab}"]` : `[data-side="${side}"]`, D.el).focus({ preventScroll: true });
});
// Your sportsbook may have a different number, so the line can be moved and everything is worked out again.
function moveLine(n) { const k = D.p.id + D.c; if (n != null && n > 0 && n < 100 && n !== D.p.markets[D.c].line) custom[k] = n; else if (n == null || n === D.p.markets[D.c].line) delete custom[k]; panel(); }
document.addEventListener('change', e => { if (D && e.target.id === 'mv') { const n = parseFloat(e.target.value.replace(',', '.')); moveLine(n > 0 ? n : null); $('#mv')?.focus({ preventScroll: true }); } });
document.addEventListener('pointerdown', e => { touch = e.pointerType === 'touch'; }, true);
document.addEventListener('keydown', e => {
  const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; touch = false;
  if (D) { if (e.key === 'Escape') leave(); else if (dir && e.target.dataset.tab) { e.preventDefault(); const l = lined(D.p); $(`[data-tab="${l[mod(l.indexOf(D.c) + dir, l.length)]}"]`, D.el).click(); } return; }
  if (!W) return;
  if (e.key === 'Escape') location.hash = 'game-' + W.id;
  else if (dir && e.target.closest?.('.fan,.shelf')) { e.preventDefault(); const l = [...e.target.parentElement.children]; l[mod(l.indexOf(e.target) + dir, l.length)].focus(); }
  else if (dir && e.target.closest?.('.pour') && /Left|Right/.test(e.key)) { e.preventDefault(); turn(dir); }
});


// The case for a pick, in numbers.
function why(p, ev) {
  const l10 = p.log.slice(0, 10), O = ev.side, parts = CATS[ev.cat].parts, o = p.opp, v = l10.map(x => stat(x, ev.cat)), names = parts.map(k => PART[k]).join(' + ');
  const a = avg(parts.map(k => o.allow[k] ?? 1)), more = a >= 1, help = (O === 'over') === more, rows = [
    [`${ev.h10}/${ev.n10}`, 'Recent form', `Went ${O} ${ev.line} in ${ev.h10} of the last ${ev.n10}, averaging ${f1(avg(v))}.`, ev.h10 / ev.n10 >= .6],
    [`${ev.hs}/${ev.ns}`, 'This season', `${O === 'over' ? 'Over' : 'Under'} in ${Math.round(ev.hs / ev.ns * 100)}% of games.`, ev.hs / ev.ns >= .52],
    [`${more ? '+' : '−'}${Math.abs((a - 1) * 100).toFixed(0)}%`, `Matchup: ${esc(o.abbr)} vs ${p.posName}`, `Allows ${Math.abs(a - 1) < .005 ? 'an average number of' : more ? 'more' : 'fewer'} ${names} ${Math.abs(a - 1) < .005 ? '' : 'than average '}to ${p.posName}.`, Math.abs(a - 1) < .03 ? null : help]];
  if (ev.lineup) rows.splice(1, 0, [`${ev.lineup.h}/${ev.lineup.n}`, 'Tonight’s lineup', `Went ${O} in ${ev.lineup.h} of ${ev.lineup.n} with ${esc(ev.lineup.who)}.`, ev.lineup.h / ev.lineup.n >= .7 ? true : ev.lineup.h / ev.lineup.n < .5 ? false : null]);
  if (p.role) { const r = p.role, n = r.out.slice(0, 3); rows.push([`${f1(r.shots[0])} → ${f1(r.shots[1])}`, 'Bigger role lately', `Shots a game over the last 5, with minutes up from ${f1(r.min[0])} to ${f1(r.min[1])}. Out: ${esc(n.join(', '))}${r.out.length > 3 ? ` and ${r.out.length - 3} more` : ''}.`, null]); }
  if (o.form) { const f = o.form, c = ev.checks.find(c => c.label === 'Opponent form'); rows.push([`${f.w}–${f.n - f.w}`, `${esc(o.abbr)} last ${f.n}`, `No. ${f.rank} defense in that stretch${Math.abs(f.streak) >= 3 ? `, ${Math.abs(f.streak)} ${f.streak > 0 ? 'wins' : 'losses'} in a row` : ''}.`, c && !c.ok ? false : null]); }
  if (o.drtg) { const good = o.drank <= 10, bad = o.drank > o.of - 10; rows.push([f1(o.drtg), `${esc(o.abbr)} defensive rating`, `${nth(o.drank)} best of ${o.of}. Plays ${Math.abs((o.pace - 1) * 100).toFixed(1)}% ${o.pace >= 1 ? 'faster' : 'slower'} than average.`, parts.includes('pts') && (good || bad) ? (O === 'under') === good : null]); }
  rows.push([f1(avg(l10.map(x => x.min))), 'Minutes', `A game lately, from ${Math.min(...l10.map(x => x.min))} to ${Math.max(...l10.map(x => x.min))}.`, ev.checks[1]?.ok ?? null]);
  const c = consensus(p.guides?.[ev.cat], O, ev.line);
  if (c.yes + c.no) rows.unshift([`${c.yes}/${c.yes + c.no}`, 'Outside picks', c.no ? `${c.yes} outside ${c.yes === 1 ? 'opinion agrees' : 'opinions agree'}, ${c.no} ${c.no === 1 ? 'does' : 'do'} not.` : 'Every outside opinion we found agrees.', c.yes > c.no ? true : c.yes < c.no ? false : null]);
  const m = met(p)[0]; if (m) { const n = parts.reduce((t, k) => t + m[k], 0); rows.push([n, `Last game vs ${esc(o.abbr)}`, `${dfull(m.date)}, in ${m.min} minutes.`, n === ev.line ? null : (n > ev.line) === (O === 'over')]); }
  for (const x of p.absences.filter(x => x.split).sort((x, y) => Math.abs(y.split.min) - Math.abs(x.split.min)).slice(0, 1)) { const d = parts.reduce((s, k) => s + (x.split[k] ?? 0), 0); rows.push([`${d >= 0 ? '+' : '−'}${f1(Math.abs(d))}`, `${esc(x.name)} out`, `${names[0].toUpperCase() + names.slice(1)} change in ${x.split.games} games without them.`, Math.abs(d) < .5 ? null : (d > 0) === (O === 'over')]); }
  rows.push([f1(ev.proj), 'Our own projection', `${f1(Math.abs(ev.proj - ev.line))} ${ev.proj > ev.line ? 'above' : 'below'} the ${ev.line} line.`, (ev.proj > ev.line) === (O === 'over')]);
  return `<dl class="why">${rows.map(([n, t, d, ok]) => `<div class="${ok == null ? '' : ok ? 'yes' : 'nah'}"><dt>${t}</dt><dd class="mono">${n}</dd><p>${d}</p></div>`).join('')}</dl>`;
}
// This season's games against tonight's opponent, newest first. Shown for context; one game does not change a rating.
const abbrOf = id => [...S.games, ...S.upcoming].flatMap(g => [g.home, g.away]).find(t => t.id === id)?.abbr;
const met = p => p.log.filter(x => x.opp === p.opp.abbr).map(x => ({ ...x, team: abbrOf(x.team) }));
// A top shooter is out: this player's own numbers with and without them. Context only.
function optionCard(p, cat, line) {
  const t = p.option; if (!t) return '';
  const on = CATS[cat]?.parts ?? [], l = p.log.filter(x => t.ids.includes(x.id)), over = l.filter(x => stat(x, cat) > line).length;
  const row = (k, n) => `<tr class="${on.includes(k) ? 'on' : ''}"><th scope="row">${n}</th><td>${f1(t.with[k])}</td><td><b>${f1(t.without[k])}</b></td></tr>`;
  return `<section class="card opt"><h2>${t.top ? 'Top option tonight' : 'More shots tonight'}</h2><p class="muted">${esc(t.star)} is out.${line != null && l.length ? ` Over ${line} ${esc(cat)} in ${over} of ${l.length} without them.` : ''}</p>
    <table><thead><tr><th scope="col">Average</th><th scope="col">With<small>${t.with.n} games</small></th><th scope="col">Without<small>${t.without.n} games</small></th></tr></thead><tbody>${row('shots', 'Shots*')}${row('pts', 'Points')}${row('reb', 'Rebounds')}${row('ast', 'Assists')}${row('tpm', 'Threes')}${row('min', 'Minutes')}</tbody></table>
    <p class="muted small">*Includes trips to the free-throw line. For context only: the line may already be higher because of this.</p></section>`;
}
const dfull = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
function lastMet(p, cat, line) {
  const l = met(p), o = esc(p.opp.abbr); if (!l.length) return `<section class="card met"><h2>Last game vs ${o}</h2><p class="muted">${esc(p.name)} has not faced ${o} this season.</p></section>`;
  const x = l[0], v = stat(x, cat), res = line == null ? null : v === line ? 'push' : v > line ? 'over' : 'under', short_ = CATS[cat].short, solo_ = ['PTS', 'REB', 'AST', '3PM'].includes(cat);
  const cells = [...(solo_ ? [] : [[short_, v, 1]]), ['PTS', x.pts, cat === 'PTS'], ['REB', x.reb, cat === 'REB'], ['AST', x.ast, cat === 'AST'], ['3PM', x.tpm, cat === '3PM'], ['MIN', x.min]];
  const where = x => `${x.home ? 'vs' : 'at'} ${o}${x.team && x.team !== team(p).abbr ? `, with ${esc(x.team)}` : ''}`;
  return `<section class="card met"><h2>Last game vs ${o}</h2><p class="muted">${dfull(x.date)}, ${where(x)}${res ? `. ${res === 'push' ? `Landed on ${line}` : `Went ${res} ${line}`}` : ''}.</p>
    <dl class="mstats">${cells.map(([n, a, on]) => `<div${on ? ' class="on"' : ''}><dt>${n}</dt><dd class="mono">${a}</dd></div>`).join('')}</dl>
    ${l.length > 1 ? `<h3>Earlier this season</h3><ul class="mlist">${l.slice(1).map(y => `<li><span>${dfull(y.date)}, ${where(y)}</span><b class="mono">${stat(y, cat)} ${short_}</b><span class="muted">${y.pts} PTS, ${y.reb} REB, ${y.ast} AST, ${y.min} min</span></li>`).join('')}</ul>` : ''}</section>`;
}
const priceTable = (p, cat, side) => { const b = (p.guides?.[cat] ?? []).find(x => x.books?.length > 1); if (!b) return ''; const l = b.books.map(x => x.line), lo = Math.min(...l), hi = Math.max(...l), best = side && b.side === side ? [...b.books].sort((x, y) => (side === 'over' ? x.line - y.line : y.line - x.line) || y.price - x.price)[0] : null; return `<p class="small gb">${b.books.length} sportsbooks: ${lo === hi ? `all at ${lo}` : `${lo} to ${hi}`}${best ? `. Best ${side}: <b>${best.line} (${price(best.price)}) at ${esc(best.book)}</b>` : ''}</p>`; };
const guideList = (p, cat, ev) => { const t = priceTable(p, cat, ev?.side); return `<div class="guides">${t}</div>`; };
// A Best Bet keeps the line it was picked at, so say so when the market has moved or the player is ruled out.
const moved = (p, ev) => /^out/i.test(p.injury?.status ?? '') ? 'Ruled out' : ev.now != null ? `Line is now ${ev.now}` : '';
function bestCard({ p, ev, got }) {
  const g = G.get(p.gameId), risk = ev.cons.slice(0, 2);
  return `<article class="bcard${ev.verdict === 'best' ? ' gold' : ''}"><a class="pic" href="${solo(p)}" aria-label="${esc(p.name)}">${art(team(p))}${bigFace(p)}</a><div class="body"><div class="tags">${tag(ev.verdict)}${ev.chance == null ? '' : `<span class="mono"><b>${Math.round(ev.chance * 100)}%</b> chance</span>`}</div><div><p class="bet">${esc(p.name)}: ${bet(ev)}</p><p class="muted">${vs(p)}, ${time(g.start)}${ev.price != null ? `, ${price(ev.price)}` : ''}${moved(p, ev) ? `. <b>${moved(p, ev)}</b>` : ''}</p>${cautions(ev)}</div>
  ${got?.why ? `<div><h4>Why it missed</h4>${li(got.why, 'b', 'no')}</div>` : ''}${why(p, ev)}${guideList(p, ev.cat, ev)}${risk.length ? `<div><h4>Watch out for</h4>${li(risk, 'b', 'no')}</div>` : ''}<div class="actions"><a class="btn main" href="${href(p, ev.cat)}">Full analysis</a>${got ? '' : `<button class="btn" data-legs="${p.id}:${ev.cat}" data-add>Add to parlay</button>`}</div></div></article>`;
}
function chart(l, v, line, cat) {
  const max = Math.max(...v, line ?? 0, 1) * 1.14;
  return `<div class="chart" style="--n:${l.length}" role="group" aria-label="${CATS[cat].label} in the last ${l.length} games">${l.map((x, i) => { const h = v[i] / max * 100, hit = line == null || v[i] > line; return `<button class="bar" aria-label="${dshort(x.date)} ${x.home ? 'vs' : 'at'} ${esc(x.opp)}: ${v[i]}${line == null ? '' : hit ? ', over' : ', under'}"><span class="${line == null ? '' : hit ? 'hit' : 'miss'}" style="height:${h}%;${line == null ? 'background:var(--sky)' : ''}"></span><b style="bottom:calc(${h}% + 1px)">${v[i]}</b><span class="tip" style="height:auto;width:auto;border-radius:12px">${dshort(x.date)} ${x.home ? 'vs' : 'at'} ${esc(x.opp)}<br>${x.pts} pts, ${x.reb} reb, ${x.ast} ast<br>${x.min} minutes, ${x.fga} shots</span></button>`; }).join('')}${line != null ? `<div class="thr" data-max="${max}" role="slider" tabindex="0" aria-label="Drag to move the line" aria-orientation="vertical" aria-valuemin="0.5" aria-valuemax="${Math.max(line, Math.floor(max) - .5)}" aria-valuenow="${line}" style="bottom:${line / max * 100}%"><em>${line}</em></div>` : ''}</div><div class="xl" style="--n:${l.length}" aria-hidden="true">${l.map(x => `<span>${esc(x.opp)}<small><span class="yr">${+x.date.slice(5, 7)}/</span>${+x.date.slice(8)}</small></span>`).join('')}</div>${line != null ? '<p class="small muted" style="margin-top:12px"><span class="dot strong" style="display:inline-block"></span> Over the line &nbsp; <span class="dot avoid" style="display:inline-block"></span> Under the line</p>' : ''}`;
}

/* ---------- shell ---------- */
const NAV = [['home', 'Home'], ['games', 'Games'], ['best', 'Best bets'], ['finder', 'Prop finder'], ['parlay', 'Parlay'], ['preferences', 'Preferences']];
function render(keep) {
  if (!S) return; // still loading; the first load renders whatever page is open
  const [r, a, b] = (location.hash.slice(1) || 'home').split('-'), fn = Object.hasOwn(pages, r) ? pages[r] : pages.home;
  const cur = { game: 'games', player: 'games', prop: 'finder', history: 'best', stronghistory: 'home' }[r] ?? r;
  $('#nav').innerHTML = NAV.map(([k, n]) => `<a href="#${k}" ${k === cur ? 'aria-current="page"' : ''}>${n}${k === 'parlay' && legs.length ? `<span class="count">${legs.length}</span>` : ''}</a>`).join('');
  $('#tabs').innerHTML = NAV.slice(0, 5).map(([k, n]) => `<a href="#${k}" ${k === cur ? 'aria-current="page"' : ''}>${icon(k, 22)}${n.replace('Prop finder', 'Finder')}</a>`).join('');
  $('.gear').innerHTML = icon('preferences', 22);
  const y = scrollY, opened = keep ? [...main.querySelectorAll('details')].map(d => d.open) : null;
  main.innerHTML = fn(a, b); if (!keep && D) leave(true); mountWheel(); mountBelt(); document.body.classList.toggle('full', r === 'player'); if (r === 'player' && b && !keep && W && lined(W.list[W.cur]).includes(b)) deep(b);
  opened?.forEach((o, i) => { const d = main.querySelectorAll('details')[i]; if (d) d.open = o; });
  scrollTo(0, keep ? y : 0);
}
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2200); };
const focusBack = s => $(s)?.focus({ preventScroll: true });
main.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
  if (d.game) choose(d.game);
  else if ('pause' in d) { paused = !paused; t.setAttribute('aria-pressed', paused); t.innerHTML = icon(paused ? 'play' : 'pause'); }
  else if (d.pan) { R.v = 0; R.glide = (R.glide || 0) + d.pan * R.el.querySelector('.snap').offsetWidth * 1.06 * (innerWidth > 760 ? 2 : 1); }
  else if (d.turn) turn(+d.turn);
  else if (d.day) { day = d.day; render(1); focusBack(`[data-day="${d.day}"]`); }
  else if ('cat' in d) { filt.cat = d.cat; filt.n = 40; render(1); focusBack(`[data-cat="${d.cat}"]`); }
  else if ('more' in d) { filt.n += 40; render(1); }
  else if (d.legs) {
    if ('add' in d) { const [id, cat] = d.legs.split(':'); if (inLegs(id, cat)) return void (location.hash = 'parlay'); legs = [...legs.filter(l => !l.startsWith(id + ':')), d.legs]; toast('Added to your parlay'); store.set('legs', legs); render(1); }
    else { legs = d.legs.split(','); store.set('legs', legs); toast('Added to your parlay'); if (location.hash === '#parlay') render(1); else location.hash = 'parlay'; }
  } else if (d.hday) { hday = d.hday; render(1); } else if (d.pick) {
    const [id, cat, side] = d.pick.split(':'), had = inLegs(id, cat, side); legs = legs.filter(k => !k.startsWith(`${id}:${cat}:`) && k !== `${id}:${cat}`); if (!had) legs = [...legs, d.pick];
    const spotOf = () => $(`[data-pick="${d.pick}"]`), y = spotOf().getBoundingClientRect().top;
    store.set('legs', legs); render(1); const b = spotOf(); if (b) { scrollBy({ top: b.getBoundingClientRect().top - y, behavior: 'instant' }); b.focus({ preventScroll: true }); } const on = $('.meter .on'); if (on) toast(`Your parlay: ${on.textContent}`); // the list stays put while the parlay above it grows
  } else if ('pmore' in d) { pk.n += 10; render(1); } else if (d.drop) { legs = legs.filter(l => l !== d.drop); store.set('legs', legs); render(1); }
  else if ('clear' in d) { legs = []; store.set('legs', legs); render(1); }
  else if (d.step || 'reset' in d) { const [, id, cat] = location.hash.split('-'), k = id + cat, base = custom[k] ?? P.get(id).markets[cat]?.line ?? Math.floor(avg(P.get(id).log.slice(0, 10).map(x => stat(x, cat)))) - .5; if (d.step) custom[k] = Math.max(.5, base + +d.step); else delete custom[k]; render(1); focusBack(d.step ? `[data-step="${d.step}"]` : '#line'); }
});
main.addEventListener('change', e => {
  if (e.target.id === 'hday') { hday = e.target.value; render(1); $('#hday')?.focus(); return; }
  if (e.target.id === 'pgame' || e.target.id === 'pcat') { const id = e.target.id; pk[id === 'pgame' ? 'game' : 'cat'] = e.target.value; pk.n = 10; render(1); $('#' + id)?.focus({ preventScroll: true }); return; }
  const { id, value: v } = e.target;
  if (id === 'line') { const [, pid, cat] = location.hash.split('-'), n = parseFloat(v.replace(',', '.')); if (n > 0 && n < 100) custom[pid + cat] = n; else delete custom[pid + cat]; render(1); }
  else if (id === 'p-tz' || id === 'p-team') { prefs[id.slice(2)] = v; store.set('prefs', prefs); render(1); toast('Saved'); }
  else if (id.startsWith('f-')) { filt[id.slice(2)] = v; filt.n = 40; render(1); focusBack('#' + id); }
});
const find = q => { filt = { ...filt, q, cat: '', v: '', game: '', side: '', n: 40 }; if (location.hash === '#finder') render(); else location.hash = 'finder'; };
main.addEventListener('submit', e => { e.preventDefault(); find($('#q').value); });
$('#top-search').addEventListener('submit', e => { e.preventDefault(); find($('#hq').value); $('#hq').value = ''; });
main.addEventListener('input', e => { if (e.target.id === 'pq') { pk.q = e.target.value; pk.n = 10; render(1); const q = $('#pq'); q.focus({ preventScroll: true }); q.setSelectionRange(q.value.length, q.value.length); return; } if (e.target.id === 'q' && location.hash === '#finder') { filt.q = e.target.value; filt.n = 40; render(1); const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); } });
addEventListener('hashchange', () => { if (location.hash === '#main') return main.focus(); render(); main.focus({ preventScroll: true }); });

const KEYS = ['id', 'date', 'opp', 'home', 'st', 'min', 'pts', 'reb', 'ast', 'tpm', 'tpa', 'fga', 'fta', 'margin', 'stl', 'blk', 'team'];
async function boot(first) {
  try {
    const r = await fetch(`slate.json?t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    // New code went live: load it, once per version so a slow server copy can never cause a loop.
    const mine = document.documentElement.dataset.v;
    if (mine && d.version && d.version !== mine && store.get('reloaded', '') !== d.version) { store.set('reloaded', d.version); location.reload(); return; }
    if (!first && d.builtAt === S.builtAt) return;
    for (const p of d.players) p.log = p.log.map(a => Object.fromEntries(KEYS.map((k, i) => [k, a[i]])));
    S = d; P = new Map(d.players.map(p => [p.id, p])); G = new Map(d.games.map(g => [g.id, g]));
    legs = legs.filter(k => { const [i, c] = k.split(':'); return P.get(i)?.props[c]; });
    if (first || !(D || document.activeElement?.matches('main input, main select'))) render(!first); // wait while someone is typing or has a chart open
  } catch (e) { console.error(e); if (first) main.innerHTML = `<div class="page">${empty("Today's data could not be loaded", 'The free sources may be down. Refresh in a minute to try again.')}</div>`; }
}
await boot(true);
if (!S?.snapshot) { setInterval(() => boot(!S), 2 * 60e3); document.addEventListener('visibilitychange', () => { if (!document.hidden) boot(!S); }); }
