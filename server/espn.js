// ESPN public JSON: schedule, box scores, injuries, and the DraftKings lines ESPN displays.
import { get } from './http.js';
const SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const CORE = 'https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba';

const split = s => String(s ?? '0-0').split('-').map(Number);
const compact = d => d.replaceAll('-', '');

export function etDate(iso) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}
export const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
// The slate rolls over at 4 a.m. Eastern so late West Coast games stay on their own date.
export const currentSlate = (now = Date.now()) => etDate(now - 4 * 36e5);

export async function scoreboard(date) {
  const d = await get(`${SITE}/scoreboard?dates=${compact(date)}`);
  return d.events.map(e => {
    const c = e.competitions[0];
    const side = w => {
      const x = c.competitors.find(k => k.homeAway === w), t = x.team;
      return { id: t.id, abbr: t.abbreviation, name: t.name ?? t.shortDisplayName, full: t.displayName, city: t.location,
        color: '#' + (t.color ?? '263B39'), alt: '#' + (t.alternateColor ?? 'ffffff'),
        record: x.records?.find(r => r.type === 'total')?.summary ?? null, score: x.score != null ? +x.score : null };
    };
    const o = c.odds?.[0];
    return { id: e.id, date: etDate(e.date), start: e.date, seasonType: e.season?.type, state: e.status.type.state, done: !!e.status.type.completed,
      status: e.status.type.shortDetail, venue: c.venue?.fullName ?? null, place: c.venue?.address?.city ?? null,
      home: side('home'), away: side('away'),
      // ESPN's spread is from the home side: negative means the home team is favored.
      spread: o?.spread ?? null, total: o?.overUnder ?? null, lineSource: o?.provider?.name ?? null };
  });
}

// Reduced box score. Player row: [id, starter, min, pts, reb, ast, 3pm, 3pa, fgm, fga, ftm, fta, to, oreb, stl, blk]
export const ROW = { id: 0, st: 1, min: 2, pts: 3, reb: 4, ast: 5, tpm: 6, tpa: 7, fgm: 8, fga: 9, ftm: 10, fta: 11, to: 12, oreb: 13, stl: 14, blk: 15 };
export async function boxScore(game) {
  const s = await get(`${SITE}/summary?event=${game.id}`);
  const players = {}, teams = {};
  for (const t of s.boxscore.players ?? []) {
    const g = t.statistics[0], ix = Object.fromEntries(g.names.map((n, i) => [n, i]));
    const rows = [], out = [];
    for (const a of g.athletes) {
      players[a.athlete.id] = { name: a.athlete.displayName, pos: a.athlete.position?.abbreviation ?? '', num: a.athlete.jersey ?? '' };
      if (a.didNotPlay || !a.stats?.length || !(+a.stats[ix.MIN] > 0)) { out.push(a.athlete.id); continue; }
      const v = k => +a.stats[ix[k]] || 0;
      const [fgm, fga] = split(a.stats[ix.FG]), [tpm, tpa] = split(a.stats[ix['3PT']]), [ftm, fta] = split(a.stats[ix.FT]);
      rows.push([a.athlete.id, a.starter ? 1 : 0, v('MIN'), v('PTS'), v('REB'), v('AST'), tpm, tpa, fgm, fga, ftm, fta, v('TO'), v('OREB'), v('STL'), v('BLK')]);
    }
    teams[t.team.id] = { rows, out };
  }
  const pc = s.pickcenter?.find(x => !/live/i.test(x.provider?.name ?? ''));
  const slim = t => ({ id: t.id, abbr: t.abbr, score: t.score });
  return { game: { id: game.id, date: game.date, start: game.start, home: slim(game.home), away: slim(game.away), spread: game.spread ?? pc?.spread ?? null, total: game.total ?? pc?.overUnder ?? null, teams }, players };
}

export async function injuries() {
  const d = await get(`${SITE}/injuries`);
  return d.injuries.flatMap(t => t.injuries.map(i => ({
    teamId: t.id, team: t.displayName, name: i.athlete.displayName,
    playerId: i.athlete.links?.[0]?.href.match(/\/id\/(\d+)/)?.[1] ?? null,
    pos: i.athlete.position?.abbreviation ?? '', status: i.status, updated: i.date,
    note: i.shortComment ?? '', detail: i.details?.type ?? null, returnDate: i.details?.returnDate ?? null })));
}

export async function rosterBios(teamId) {
  const d = await get(`${SITE}/teams/${teamId}/roster`);
  return Object.fromEntries(d.athletes.map(a => [a.id, { height: a.displayHeight ?? null, weight: a.displayWeight ?? null, age: a.age ?? null,
    born: a.dateOfBirth?.slice(0, 10) ?? null, college: a.college?.shortName ?? a.college?.name ?? null, season: a.experience?.years ?? null }]));
}

const TYPES = { 'Total Points': 'PTS', 'Total Rebounds': 'REB', 'Total Assists': 'AST', 'Total 3-Point Field Goals': '3PM',
  'Total Points and Assists': 'PA', 'Total Points and Rebounds': 'PR', 'Total Assists and Rebounds': 'RA', 'Total Points, Rebounds, and Assists': 'PRA', 'Total Steals': 'STL', 'Total Blocks': 'BLK' };
const num = x => (x == null || x === '' ? null : /^even$/i.test(x) ? 100 : +x);

export async function propLines(gameId) {
  const d = await get(`${CORE}/events/${gameId}/competitions/${gameId}/odds/100/propBets?limit=1000`);
  return parseProps(d.items ?? []);
}
// Each market is two rows: the first priced as the over, the second as the under. Unpaired rows are dropped, not guessed.
export function parseProps(items) {
  const groups = new Map();
  for (const it of items) {
    const cat = TYPES[it.type?.name], pid = it.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1];
    const line = it.current?.target?.value ?? num(it.odds?.total?.value);
    if (!cat || !pid || line == null) continue;
    const k = `${pid}|${cat}|${line}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ price: num(it.odds?.american?.value), open: it.open?.target?.value ?? null });
  }
  const out = {};
  for (const [k, r] of groups) {
    const [pid, cat, line] = k.split('|');
    if (r.length !== 2 || r.some(x => !Number.isFinite(x.price))) continue;
    const m = { line: +line, over: r[0].price, under: r[1].price, open: r[0].open, source: 'DraftKings via ESPN' };
    const prev = out[pid]?.[cat];
    // If alternates exist, keep the most balanced one (the main line).
    if (prev && Math.abs(prev.over - prev.under) <= Math.abs(m.over - m.under)) continue;
    (out[pid] ??= {})[cat] = m;
  }
  return out;
}
