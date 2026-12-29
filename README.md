# BettorVision

NBA player-prop research guide built only on free public data. Not a sportsbook.

## Run it

Needs Node 20 or newer. There is nothing to install.

```bash
npm start
```

Then open http://localhost:3000. The server refreshes every 10 minutes and keeps its files in `data/`
(set `DATA_DIR` to a persistent disk when hosting, or the live track record is lost on redeploy).

## Automatic checks

`.github/workflows/check.yml` looks at the clock every 15 minutes, and `due` in `server/alerts.js` decides whether to check: every hour, 3 hours before the first game, 1 hour and 30 minutes before every game, and when the last game ends. An outside timer can start it too, with `timer` set, and follows the same rule. Best Bets are an early look until the big check 3 hours before the first game; that check asks every source again and locks the list. It rebuilds the site (GitHub Pages) and posts Slack alerts (`server/alerts.js`) when the secret `SLACK_BOT_TOKEN` is set. Picks and results are kept on the `record` branch. Raw outside picks are never committed.

## Where things are

| Path | What it does |
|---|---|
| `shared/engine.js` | Projections, the nine checks, ratings, and how picks fit together. Used by server, browser and backtest |
| `server/espn.js` | Schedule, box scores, injuries, DraftKings lines (all from ESPN) |
| `server/covers.js` | Reads Covers' daily picks articles, with links back |
| `server/context.js` | Minutes, role, opponent, absences, using only games before the date |
| `server/slate.js` | Builds the day's data, best bets, pairs, and grades the live record |
| `server/backtest.js` | Replays the rules over past games |
| `web/` | The site |

`npm test` runs the tests, `npm run backtest` prints the replay record.

## Good to know

- The rating thresholds are in `RULES` in `shared/engine.js`.
- ESPN's feeds are public but undocumented and can change. Player photos and team logos belong to their owners; check licensing before running this commercially.
- Not available for free: potential assists, touches, rebound chances, primary defenders. Outside picks come only from free sites whose terms do not ban automated reading (`server/sites.js` lists them).
- Behind an HTTP proxy, start with `NODE_USE_ENV_PROXY=1`.
- For a new season, set `SEASON_START=YYYY-MM-DD` and start with an empty `data/`.

## Prop wheel and graded picks

- On a matchup page, hover (or tap) the player to open a ring with one slice per posted line. Choosing a slice opens the last 10 games.
- Steals and blocks lines are shown but never rated: the rating rules were only tested on points, rebounds, assists, threes and their combos.
- Picks are saved with their line and side when first posted, in `data/tracked.json`, and graded from the final box score. Did-not-play is Void. Hit and miss labels show only on the Home picks. Past picks are on the history page, by date; the Prop finder shows every Best Bet (Strong and Lean are saved but not shown).
- On a day without games the site shows the next game day.

## Outside picks and extra factors

- `server/guides.js`, `server/covers.js` and `server/sites.js` read free public picks and projections each day. Each source counts once per prop (`consensus` in `shared/engine.js`). The page only shows how many agree, never who.
- Ratings (`evaluate` in `shared/engine.js`): Strong needs a hit in 7+ of the last 10, Best 8+. The one exception is a clear lineup effect: 70%+ (Best: 80%+ in 5+ games) in at least 4 games with tonight's lineup, and at least 30 points better than in other games.
- Every other criterion then counterchecks it: outside picks, season form, minutes, position matchup, the opponent's last 10 games (record, streak, defense), blowout risk, our projection, sportsbook odds, health. Strong may miss two (one for lineup picks), Best one. The odds can never block a pick alone.
- "Top option tonight" / "More shots tonight" (`topOption`) compares a player's numbers with and without a top-three shooter who is newly out. Information only: points overs hit 34 of 80 for new top options.
- Lesson from December 26, checked on 43 past nights: a Best Bet must have hit in at least 4 of the last 5, unless it rests on tonight's lineup, or the 3 newest games all hit right after a change (a teammate out, or 4+ minutes). An over cannot be a Best Bet when the last 3 games are under 92% of the player's usual minutes. Opponent weak spots (such as Detroit without Duren) are real but already in the lines, so they never raise a rating. A Best Bet needs at least a 52% chance, unless it hit in 9 or 10 of the last 10; dropping minutes still block it. Each pick's chance is now saved, so later reviews can check it.
- Lesson from December 25, checked on the season: an under cannot be a Best Bet when a teammate is newly out. Each losing Best Bet gets a box-score review (`lossReview`).
- A Best Bet is locked for the day in Best bets at the line it was picked at. Prop finder shows the live line. Any injury listing before the start pulls it (not counted in the record) until the player is cleared.
- "Bigger role lately" (`biggerRole`) is shown for information only; it failed the replay as a reason to upgrade.
- `chance` is a separate honest estimate, mostly from the odds. It ranks picks within a rating; it does not set the rating.
- Replay, Nov 10 to Dec 23, without outside picks: Best and Strong each hit about 55%, no better than the odds implied. A long hit streak did not add information beyond the odds. Do not tune the cut-offs to improve this.
- One prop per player in Prop finder and the record; a second only when both are Best (`onePer`). Home and Best bets show every Best Bet, with no limit. Best also needs our projection on the same side, and at least eight games when it rests on tonight's lineup.
- `server/records.js` saves every outside pick before tip-off (`data/guide-log.json`) and grades it privately.
- Full analysis and Best bets show this season's games against tonight's opponent, from the live log. Context only.
- Factors tested on 43,129 player games (2022-23 to December 2026). Kept: scoring history against the opponent (`server/versus.json`, small but repeated in both halves of the data) and a regular teammate newly out (points and assists). Not counted: career rebounds, assists and threes against the opponent. Past-season meetings are not shown on the site. Dropped because they showed no effect: Christmas games, a player's own Christmas history, facing a former team, back-to-backs, long rest, and the opponent's last eight games of defense beyond its season numbers.
- An absence counts as new unless the player's last 10 games were mostly without that teammate.

- `server/strong.js` keeps the Strong picks listed on Home (ten a day, up to 15 when the extra ones are 62% or better) in `data/strong.json`: they follow the live line until their game starts, then are frozen and graded for the Strong picks history page.
- As soon as the last game is final, the site moves to the next game day (`gameDay`). `server/parlays.js` suggests parlays by chance to hit (Best, Strong, then at most one Lean), keeps them at their lines from the big check on, and grades them in `data/parlays.json`.

- Build your own (Parlay page) takes Over or Under on any open prop. `rateParlay` in `shared/engine.js` starts at Strong and each problem caps it: Good, Consider, Bad or Avoid.

### One Best Bet per player, warnings and stars
- `limitBest`: one Best Bet per player (likeliest), a second only when one hit 9+ of 10 and the other 8+. The rest show as Strong. Locked picks count first.
- Best needs at least a 60% chance (66% of those hit on 43 past nights, 58% below it), 8 of 10, and no other risk. 7 of 10 counts only when something changed right before the 3 newest hits (a teammate went out, minutes moved).
- Last 5: at least 4 hits, or 3 when they are the 3 newest.
- The one yellow warning is "AI analysis only" (no outside support, or more disagree than agree).
- Teammate newly out or in doubt: blocks Best unless outside picks like it and it hit 70%+ in 3+ games without them.
- Under 24 minutes only blocks overs. After a trade, Best needs 3+ games on the new team with at least half hitting.
- Outside pages rotate which players they list. A projection counts for three hours after it was last listed, so a rotating list or a failed page does not flip ratings.
- Home also shows Strong picks (`picks.next`): the ten likeliest, one per player, never someone already in Best bets or with a losing record without a missing teammate (64% hit on past nights). They are not in the Best Bet record.
- A Best Bet's projection may not be too far from the line (`maxGap`): on 43 past nights those hit 45% (23 of 51) and the rest 73% (83 of 113). The cutoff was chosen on the same nights, and it would not have stopped the December 28 misses.
- `stars`: the day's likeliest Best Bet, and any Best Bet at 9+ of 10 with at least a 62% chance.
