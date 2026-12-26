// Replays the current rules over past games using only information from before each date.
// Lines are the last DraftKings numbers ESPN stored; players who sat out are treated as known absences.
import { load, save } from '../server/store.js';
import { runBacktest } from '../server/backtest.js';
const b = await runBacktest(await load('history'), await load('lines'));
await save('backtest', b);
console.log(JSON.stringify({ ...b, picks: b.picks.length }, null, 1));
