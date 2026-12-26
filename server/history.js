// Keeps the season's box scores on disk and only downloads games it has not seen.
import { scoreboard, boxScore, propLines, addDays, currentSlate } from './espn.js';
import { load, save } from './store.js';
import { pool } from './http.js';

export const SEASON_START = process.env.SEASON_START ?? '2026-10-20';

export async function updateHistory({ log = () => {}, withLines = false } = {}) {
  const h = await load('history', { games: {}, players: {}, days: [] });
  const today = currentSlate(), days = [];
  for (let d = SEASON_START; d <= today; d = addDays(d, 1)) if (!h.days.includes(d)) days.push(d);
  const missed = [];
  const boards = await pool(days, 6, async d => {
    try { return { d, g: await scoreboard(d) }; } catch (e) { missed.push(`${d}: ${e.message}`); return null; }
  });
  const want = boards.filter(Boolean).flatMap(b => b.g).filter(g => g.done && g.seasonType === 2 && !h.games[g.id]);
  // Files saved before steals and blocks were kept are filled in once. A failed download keeps the old row.
  const old = Object.values(h.games).filter(g => Object.values(g.teams).some(t => t.rows.some(r => r.length < 16)));
  want.push(...old);
  let n = 0;
  await pool(want, 8, async g => {
    try {
      const b = await boxScore(g);
      if (Object.keys(b.game.teams).length !== 2) throw new Error('box score incomplete');
      h.games[g.id] = b.game;
      for (const [id, p] of Object.entries(b.players)) h.players[id] = p;
    } catch (e) { missed.push(`${g.id}: ${e.message}`); }
    if (++n % 50 === 0) log(`${n}/${want.length} box scores`);
  });
  for (const b of boards) if (b && b.d < today && b.g.every(g => g.seasonType !== 2 || h.games[g.id] || (g.state === 'post' && !g.done))) h.days.push(b.d);
  if (want.length || days.length > 1) await save('history', h);

  if (withLines) {
    const lines = await load('lines', {});
    const need = Object.keys(h.games).filter(id => !lines[id]);
    await pool(need, 8, async id => { try { lines[id] = await propLines(id); } catch (e) { missed.push(`lines ${id}: ${e.message}`); } });
    await save('lines', lines);
  }
  return { history: h, missed, added: want.length };
}
