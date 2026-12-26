import { updateHistory } from '../server/history.js';
const r = await updateHistory({ log: console.log, withLines: process.argv.includes('--lines') });
console.log(`games ${Object.keys(r.history.games).length}, added ${r.added}, problems ${r.missed.length}`, r.missed.slice(0, 5));
