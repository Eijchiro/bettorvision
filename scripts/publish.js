// One automatic check: fresh data, new ratings, the website files in _site/, and Slack alerts. Run by .github/workflows/check.yml.
import { cp, mkdir, rm, writeFile, appendFile } from 'node:fs/promises';
import { load, save } from '../server/store.js';
import { currentSlate, addDays } from '../server/espn.js';
import { buildSlate } from '../server/slate.js';
import { alerts, send, due } from '../server/alerts.js';
const out = v => process.env.GITHUB_OUTPUT ? appendFile(process.env.GITHUB_OUTPUT, `built=${v}\n`) : null;
if (!process.env.FORCE && !due(await load('meta', null), currentSlate())) { console.log('Nothing to check right now.'); await out(false); process.exit(0); }
const slate = await buildSlate(), tracked = await load('tracked', []);
await rm('_site', { recursive: true, force: true }); await mkdir('_site/shared', { recursive: true });
await cp('web', '_site', { recursive: true }); await cp('shared/engine.js', '_site/shared/engine.js');
await writeFile('_site/slate.json', JSON.stringify(slate));
await save('meta', { today: currentSlate(), date: slate.date, builtAt: slate.builtAt, starts: slate.games.map(g => g.start), ungraded: tracked.filter(x => x.date < slate.date && x.date >= addDays(currentSlate(), -1) && x.top && x.win == null && !x.void && !x.pulled).length, allFinal: slate.games.every(g => g.state === 'post'), open: tracked.filter(x => x.date === slate.date && x.top && x.win == null && !x.void && !x.pulled).length });
console.log(slate.date, slate.games.length, 'games,', slate.picks.top.length, 'open best bets;', JSON.stringify(slate.coverage));
const { SLACK_BOT_TOKEN: token, SLACK_CHANNEL: channel } = process.env, a = alerts(tracked, slate, await load('alerts', {}));
if (!token) console.log(`Slack is not set up. ${a.posts.length} alert(s) waiting.`);
else {
  let failed = false;
  for (const p of a.posts) try { await send(p.text, token, channel); await save('alerts', p.state); console.log('Posted:', p.text.split('\n')[0]); } catch (e) { failed = true; console.error(`::warning::${e.message}`); break; } // not saved, so it is tried again next time
  if (!failed) await save('alerts', a.state);
}
await out(true);
