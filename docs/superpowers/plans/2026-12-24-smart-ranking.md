# Smart Ranking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the fixed-step rating with one that knows how sure it is about each player, turns that into a visible rank (tier and division), and shows every player how good they are and why it moved.

**Architecture:** All rating maths is pure and lives in `src/shared/skill.ts` (no clock, no storage), so every rule is unit-tested. The record books (`src/server/records.ts`) store a rating and an uncertainty per player, apply the maths once per finished match inside the existing transaction, and keep a short history. The client only displays what the server returns.

**Tech Stack:** TypeScript, Vitest, Cloudflare Durable Object SQLite (existing `Records` object). No new dependency.

**Spec:** none written; this plan carries the design in "Design" below. Rulings made without a spec are provisional.

## What is wrong today

Read from `src/shared/ranking.ts` and `src/server/records.ts`:

1. Every match moves a rating by the same step (`K = 32`), whether it is a player's first match or their five-hundredth. New players take long to reach their level; veterans bounce.
2. The system does not know how sure it is. One lucky win puts a newcomer above a player with 200 matches on the all-time table.
3. A match with any bot in it never counts. With two people in the office, most matches never touch the rating.
4. Someone who leaves a match they are losing keeps whatever place their score gives them.
5. In a team match each player is placed by their own score, so a player on the losing team can gain rating from their own teammates.
6. At each month's end every rating is pulled a third of the way back to 1000, which punishes good players for a calendar date.
7. A rating is a bare number. Nothing says "you are a Captain", how far the next rank is, or why the number moved.
8. Two players can trade wins all evening and each match counts in full.

## Design

### The rating: a number and how sure we are

Each player has `r` (skill estimate, starts 1000) and `rd` (uncertainty, starts 350, never below 60). The update is Glicko-1, applied to every pair of players in the match:

- `q = ln(10) / 400`
- `g(rd) = 1 / sqrt(1 + 3 q² rd² / π²)`
- `E(r, rj, rdj) = 1 / (1 + 10^(−g(rdj) (r − rj) / 400))`
- For player *i* against each opponent *j* with outcome `s` (1 better place, 0.5 same, 0 worse) and weight `w`:
  `A = Σ w · g(rdj)² · E (1 − E)`, `B = Σ w · g(rdj) · (s − E)`
- `rd' = sqrt(1 / (1/rd² + q² A))`, `r' = r + q · rd'² · B`

A new player's first matches move them a lot and their `rd` drops fast; a settled player moves a little. Beating someone the system is unsure about counts for less than beating someone it knows.

**Weight of one pair** is the product of:

| Factor | Value | Why |
|---|---|---|
| Match size | `(1 + 0.15 (n − 2)) / (n − 1)` for `n` players | The `n − 1` results of one match are one event, not `n − 1` separate ones; a bigger field counts for a little more |
| Bot opponent | `0.5` | A bot is a known, beatable quantity |
| Opponent left early | `0.5` | Beating someone who quit proves less |
| Same pair again today | `1` for the first 3 rated matches of the UTC day, `0.5` for the 4th to 7th, `0.25` after | Stops two players trading wins |

### Who is compared with whom

- **Free for all:** every pair, by place.
- **Teams:** places are the teams' places (team score = sum of members). A player is compared with every member of the other team and with none of their own.
- **Left before the end** (`finished === false`): placed below everyone who finished, whatever their score.
- **Bots** take part as opponents with fixed ratings and `rd = 0`, and are never updated: easy 800, steady 1000, sharp 1200. A player far above a bot gains almost nothing from beating it and loses a lot by losing to it, so bots cannot be farmed.

### What counts

A match is rated when it has at least one person and at least two players, is not the range, a daily or weekly challenge or a campaign level, and nobody brought banked money (`m.banked`). Today's rule also demands "no bots"; that part goes. Tournament duels count.

### Staying away

Before each rated match, a player's `rd` grows with the days since their last one: `rd = min(350, sqrt(rd² + 325 · days))`. A fully settled player (60) is back to fully unsure (350) after a year away, and barely changed after a week.

### Rank points, placement and tiers

- **Rank points** = `max(0, round(r − 2 · rd))`. This is the number shown and sorted on. It is a cautious estimate: it only rises when the system is sure, so a lucky newcomer cannot top the table.
- **Placement:** a player is "in placement" until 5 rated matches are played. They see "Placement 3 of 5" instead of a rank and are left off the all-time table.
- **Tiers**, by rank points:

| Tier | Points | Divisions |
|---|---|---|
| Recruit | 0 to 399 | III, II, I |
| Gunner | 400 to 599 | III, II, I |
| Sergeant | 600 to 799 | III, II, I |
| Captain | 800 to 999 | III, II, I |
| Major | 1000 to 1199 | III, II, I |
| Colonel | 1200 to 1399 | III, II, I |
| General | 1400 and up | none; shown with the points |

  Divisions split a tier into three equal bands, III lowest. A player drops a tier only when 25 points below its floor, so one loss at the boundary does not strip a rank just earned.

### Seasons

The month still closes with its top three written down. The pull toward 1000 is removed. Instead every rated player's `rd` becomes `min(350, sqrt(rd² + 100²))`: ranks soften, the first matches of the new season move more, and nobody is punished for being good. Each player's best tier of the season is kept.

### Form (shown, never rated)

Alongside the rank, the profile shows how the player plays: hit rate, damage per shot, knockouts per match, win rate over the last 20 matches, and best single hit. These come from the stats the match already keeps (`player.stats`). They do not feed the rating: a rating built on damage would reward padding damage over winning.

### What the player sees

- **Profile:** tier badge, division, rank points, a bar to the next division, "sure / still settling" wording for `rd`, a small chart of the last 30 rated matches, the form card.
- **Results:** "+18 rank points", the new rank, and a promotion or demotion line when it happens. One line of reason when the move is unusual ("counted half: you have played Watcher 4 times today").
- **Room:** tier badge by every seat. For the host: a line saying how even the match is, and in team matches a "Balance teams" button.
- **Leaderboards:** sorted by rank points, with tier badges; players in placement are not listed.

### Migration

On first run each existing player keeps `r` and gets `rd = max(60, 350 − 30 · ranked)`. No history is invented.

## Decisions I made that you may want to overturn

1. **Bot matches count, at half weight.** Without this the ranking stays empty in an office of two. Cost if wrong: ranks reflect skill against bots more than against people.
2. **Rank points are the cautious figure (`r − 2·rd`), not the raw estimate.** Cost: a new player's number starts low (300) and climbs for their first matches even when they lose some.
3. **Guests are ranked like accounts.** The game is office-only; a guest who clears their browser starts again. Cost: a guest can shed a bad rank by clearing storage.
4. **Form never affects rank.** Cost: a player who deals most of the damage but loses gets no credit for it.
5. **Rank names are plain military ranks.** Easy to read; not distinctive. Say if you want invented names.

## Global Constraints

- Language strings go in `src/client/lang/en.ts` only.
- Rating maths must be deterministic: no `Date.now()` or `Math.random()` inside `src/shared/skill.ts`; time comes in as an argument.
- Every commit is by explicit path, with no attribution trailer; branch `roadmap-phases-1-5`; nothing is deployed.
- Before each commit: `npm run typecheck`, `npx vitest run --shard=1/3`, `2/3`, `3/3`, `npm run build`.
- `src/server/accountBook.ts`, `src/server/accounts.ts` and `public/admin.html` belong to the login session: do not edit; tell that session what changed.

## Review Focus

1. A player with `rd = 350` beats a settled 1600 player: the newcomer gains a lot, the veteran loses little, and nobody's `rd` rises.
2. An eight-player match must not move anyone by more than a two-player match against the same strength would by a wide margin (bounded by the size weight).
3. A team match where both teams have equal total score: all cross-team pairs are draws; nobody on the same team is compared.
4. A player who has left and a bot in the same match: weights multiply (0.25), places are still consistent.
5. A match recorded twice (retry): the second write must not rate again (existing `recorded` flag in the room covers this; the store must not double-apply within one transaction).

---

### Task 1: The rating maths

**Files:**
- Create: `src/shared/skill.ts`
- Test: `tests/skill.test.ts`

**Interfaces:**
- Produces:
  - `interface Skill { r: number; rd: number }`
  - `const START: Skill` = `{ r: 1000, rd: 350 }`, `RD_MIN = 60`, `RD_MAX = 350`
  - `interface Seat { id: string; place: number; skill: Skill; bot?: number; left?: boolean; team?: number }`
  - `pairWeight(n: number, opp: { bot?: number; left?: boolean }, timesToday: number): number`
  - `rateMatch(seats: Seat[], timesToday?: (a: string, b: string) => number): Record<string, Skill>` (people only; bots are in `seats` but not in the result)
  - `rest(skill: Skill, days: number): Skill`
  - `botSkill(level: number): Skill`

- [ ] **Step 1: Write the failing tests** in `tests/skill.test.ts`:
  - two equal settled players (`rd 60`): winner gains what the loser loses, within 1 point; both `rd` stay at or above 60
  - a `rd 350` newcomer beating a `{1600, 60}` player gains more than 150; the veteran loses fewer than 15
  - beating a stronger player pays more than beating a weaker one
  - `rd` never rises from playing and never falls below `RD_MIN`
  - eight equal players: first place gains, last loses, the middle moves less than either, total change is within 8 points of zero
  - `pairWeight(2, {}, 0)` is 1; `pairWeight(8, {}, 0)` is `(1 + 0.9) / 7`; bot halves it; left halves it; `timesToday` 3 gives ×0.5 and 7 gives ×0.25
  - teams: seats with `team` set are not compared with teammates (a player on the winning team gains even when last by score among teammates)
  - a seat with `left: true` is treated as placed below every seat that finished
  - `rest({ r: 1500, rd: 60 }, 365).rd` is 350 (within 1); `rest(s, 0)` returns `s`; `r` never changes
  - `botSkill(1)`, `(2)`, `(3)` are `{800,0}`, `{1000,0}`, `{1200,0}`; a 1600 player beating `botSkill(1)` gains fewer than 2 points
- [ ] **Step 2: Run** `npx vitest run tests/skill.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/shared/skill.ts` with the formulas in "Design". Results are rounded to one decimal for `r` and `rd`.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `git add -- src/shared/skill.ts tests/skill.test.ts` then commit "Add a rating that knows how sure it is".

### Task 2: Rank points, placement and tiers

**Files:**
- Create: `src/shared/tiers.ts`
- Test: `tests/tiers.test.ts`
- Modify: `src/client/lang/en.ts`

**Interfaces:**
- Consumes: `Skill` from Task 1.
- Produces:
  - `rankPoints(s: Skill): number`
  - `const PLACEMENT = 5`
  - `const TIERS: readonly { id: 'recruit'|'gunner'|'sergeant'|'captain'|'major'|'colonel'|'general'; from: number }[]`
  - `interface Rank { tier: string; division: 0|1|2|3; points: number; into: number; span: number; placed: boolean; left: number }` (`division` 0 for General; `into`/`span` are progress through the division; `left` is placement matches remaining)
  - `rankOf(s: Skill, rated: number, was?: string): Rank` (`was` is the tier held before, for the 25-point demotion guard)
  - `rankChange(before: Rank, after: Rank): 'up' | 'down' | null`

- [ ] **Step 1: Write the failing tests:** points for `{1000,350}` is 300 and never negative; each tier boundary from the table; divisions at 400/467/534; General has division 0; `rankOf(s, 3).placed` is false with `left` 2; holding Captain at 790 points stays Captain, at 774 becomes Sergeant; `rankChange` reports up, down and null; every tier id has `rank.<id>` in `en`, plus `rank.placement`, `rank.points`, `rank.division.1..3`, `rank.next`, `rank.settling`, `rank.sure`, `rank.promoted`, `rank.demoted`.
- [ ] **Step 2: Run** the test. Expected: FAIL.
- [ ] **Step 3: Implement** `src/shared/tiers.ts` and add the keys to `en.ts`.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** "Turn a rating into rank points, placement and tiers".

### Task 3: What a result carries

**Files:**
- Modify: `src/shared/ranking.ts`
- Test: `tests/ranking.test.ts`

**Interfaces:**
- Produces, on `ResultPlayer`: `team?: number`, `shots?: number`, `hits?: number`, `dmg?: number`, `best?: number`.
- Changes `resultOf`: `ranked` is true for at least one person and at least two players, not range, not daily, not campaign, not banked. In a team match `place` is the team's place (teams ordered by summed score); otherwise unchanged.

- [ ] **Step 1: Change the tests first:** the existing "ranked only for two or more humans and no bots" test becomes "rated with one person and a bot, not alone, not on the range, not with banked money"; add "a team match places every member by their team's total" and "carries each player's shots, hits, damage and best hit".
- [ ] **Step 2: Run.** Expected: the changed and new tests FAIL.
- [ ] **Step 3: Implement** in `resultOf`.
- [ ] **Step 4: Run** `npx vitest run tests/ranking.test.ts tests/soak.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** "Rate matches with bots, place team matches by team, and carry each player's shooting".

### Task 4: Storing and applying it

**Files:**
- Modify: `src/server/records.ts`
- Create: `src/shared/rated.ts` (the pure step the store calls), `tests/rated.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 3.
- Produces, in `src/shared/rated.ts`:
  - `interface Book { skill: Skill; rated: number; last: number; tier: string }`
  - `applyResult(r: MatchResult, books: Record<string, Book>, timesToday: (a: string, b: string) => number): Record<string, { skill: Skill; delta: number; before: Rank; after: Rank; note: 'repeat' | 'bots' | 'left' | null }>` (rests each person by days since `last`, calls `rateMatch`, returns nothing for an unrated result)
  - `migrate(rating: number, ranked: number): Skill`
- Storage:
  - `players` gains columns `rd REAL NOT NULL DEFAULT 350`, `rated_at INTEGER NOT NULL DEFAULT 0`, `tier TEXT NOT NULL DEFAULT ''`, `peak INTEGER NOT NULL DEFAULT 0` (added with `ALTER TABLE` guarded by a `state` key `skill_v1`, which also runs `migrate` over existing rows once)
  - `CREATE TABLE rating_log (id TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL, points INTEGER NOT NULL, delta INTEGER NOT NULL, PRIMARY KEY (id, n))`, trimmed to the newest 50 per player
  - `CREATE TABLE pairs (day TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, a, b))` with `a < b`; rows older than two days deleted when matches are pruned
  - `CREATE TABLE form (id TEXT PRIMARY KEY, matches INTEGER, shots INTEGER, hits INTEGER, dmg INTEGER, kills INTEGER, best INTEGER)`
  - `/forget` also clears `rating_log`, `pairs`, `form`

- [ ] **Step 1: Write failing tests** in `tests/rated.test.ts`: an unrated result returns `{}`; a player back after 200 days is rested before rating (their `rd` after the match is higher than a player who played yesterday, same result); the fourth meeting of a pair today returns `note: 'repeat'` and a smaller delta than the first; a match with a bot returns `note: 'bots'`; `delta` is the change in rank points, not in `r`; `migrate(1200, 0)` is `{1200, 350}`, `migrate(1200, 20)` is `{1200, 60}`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `src/shared/rated.ts`, then in `Records.write` replace the block that calls `rate()` with: read each person's book, count today's pairs, call `applyResult`, write `rating` (= `r` rounded), `rd`, `rated_at`, `tier`, `peak`, `ranked + 1`, a `rating_log` row, the `pairs` counts, and the season and weekly rows (`gain` = points delta). Add the form sums for every person in every non-range match.
- [ ] **Step 4:** In `turnSeason`, replace `regress` with the `rd` softening and keep the honours. Remove `regress` and `rate` from `ranking.ts` and their tests once nothing imports them.
- [ ] **Step 5: Run** all three shards and typecheck. Expected: PASS.
- [ ] **Step 6: Check on the local server** with a scratch script: play is not needed; POST two results to a fresh local records object through a rated bot match in the browser, then read `/api/me` and confirm `rd` fell and a log row exists.
- [ ] **Step 7: Commit** "Store uncertainty, history and form, and rate every match with the new rules".

### Task 5: What the server tells the client

**Files:**
- Modify: `src/server/records.ts` (`/profile`, `/board`), `src/server/index.ts` (`/api/me` passes the new fields through; add `POST /api/ranks` taking up to 8 ids and returning `{ id: { tier, division, placed } }` for the room screen, rate-limited with `allowed(env, req, 'ranks', 240)`)
- Test: `tests/rated.test.ts` (shape helper)

**Interfaces:**
- Produces, on the profile: `rank: Rank`, `sure: boolean` (`rd <= 110`), `history: { at: number; points: number; delta: number }[]` (oldest first, at most 30), `form: { matches, hitRate, dmgPerShot, killsPerMatch, best, last20: { played, won } }`, `lastDelta: { delta, before, after, note } | null` (the newest log row, for the results screen), `position: number | null` (place on the all-time table; null in placement).
- `/board` rows gain `points`, `tier`, `division`; the all-time query becomes `WHERE ranked >= 5 ORDER BY (rating - 2 * rd) DESC`.

- [ ] **Step 1: Write a failing test** for a pure `profileRank(row, log, form)` helper in `src/shared/rated.ts` that builds those fields from stored rows (division by zero shots gives 0, not NaN; empty history gives `[]`).
- [ ] **Step 2 to 4:** run, implement, run.
- [ ] **Step 5: Check on the local server** that `/api/me` returns the fields and `/api/ranks` refuses more than 8 ids and unknown ids quietly.
- [ ] **Step 6: Commit** "Send rank, history and form to the client".

### Task 6: Profile

**Files:**
- Modify: `src/client/ui/profile.ts`, `src/client/ui/profile.css`, `src/client/lang/en.ts`
- Create: `src/client/ui/rankBadge.ts` (`rankBadge(rank: Rank, size?: 'small' | 'large'): HTMLElement`, drawn as inline SVG: a chevron count for the division on a plate tinted per tier; no picture files), `src/shared/spark.ts` (`sparkPath(values: number[], w: number, h: number): string`), `tests/spark.test.ts`

- [ ] **Step 1: Failing test** for `sparkPath`: one value gives a flat line; rising values give decreasing y; output starts with `M` and has `values.length − 1` `L` segments; equal values do not divide by zero.
- [ ] **Step 2 to 4:** run, implement, run.
- [ ] **Step 5:** Replace the Rating stat on the profile with a rank block: badge, "Captain II", rank points, bar to the next division with "64 points to Captain I", "Still settling" or "Settled", the chart, and the form card (four figures with labels). In placement: "Placement 3 of 5" and no chart.
- [ ] **Step 6: View in the browser** at desktop and at 390 wide; no sideways overflow.
- [ ] **Step 7: Commit** "Show rank, progress, history and form on the profile".

### Task 7: Results, room and leaderboards

**Files:**
- Modify: `src/client/ui/scoreboard.ts`, `src/client/ui/results.css`, `src/client/ui/lobby.ts`, `src/client/ui/lobby.css`, `src/client/ui/tables.ts`, `src/client/lang/en.ts`
- Create: `src/shared/fair.ts` (`fairness(points: number[]): 'even' | 'leaning' | 'lopsided'`; `balanceTeams(seats: { id: string; points: number }[]): Record<string, 0 | 1>`), `tests/fair.test.ts`

- [ ] **Step 1: Failing tests:** `fairness` is `even` within 150 points spread, `leaning` within 350, else `lopsided`; `balanceTeams` splits six players so the two sums differ by no more than the smallest player's points, keeps sizes within one, and is stable for equal points.
- [ ] **Step 2 to 4:** run, implement, run.
- [ ] **Step 5: Results:** under the experience line, "+18 rank points" with the badge; a promotion or demotion line; the `note` as one sentence when present. Read from `lastDelta` on the `fetchMe()` call the screen already makes; shown only when the match was rated.
- [ ] **Step 6: Room:** a small badge by each seat (from `/api/ranks`, fetched when the seat list changes, cached per id for the visit); for the host a fairness line in the match summary; in team matches a "Balance teams" button that sends the existing team-change actions.
- [ ] **Step 7: Leaderboards:** rank points and badge columns; a note that players in placement are not listed.
- [ ] **Step 8: View in the browser:** a rated bot match start to finish; the delta on results matches the profile's newest history point.
- [ ] **Step 9: Commit** "Show rank changes on results, ranks in the room and on the tables".

### Task 8: Closing checks

- [ ] `npm run typecheck`, three shards, `npm run build`: all pass.
- [ ] Two-browser match (localhost and 127.0.0.1): both players' points move in opposite directions; the second and later matches between them the same day show the repeat note from the fourth.
- [ ] A match where one browser closes mid-round: the leaver is placed last on the other player's results.
- [ ] Tell the login session: `/admin/rating` now also needs to set `rd` (send `rd=350` to reset a player), and the new `rating_log`, `pairs` and `form` tables exist.
- [ ] Update README: one paragraph on how ranking works, under the existing records section.

### Task 9: Shooting statistics and the Marksman grade

Rank says who wins. This says how well someone shoots, as its own figure beside the rank, with its own table. It never moves the rank.

**What is counted.** Today a match counts only shots, hits, damage and best hit per player (`p.stats` in `src/shared/match.ts`), and the totals are thrown away when the match ends. This task counts more and keeps it for the player's lifetime:

| Figure | How it is counted |
|---|---|
| Shots, hits, hit rate | a hit is a shot that damages an enemy tank or its shield |
| Direct hits | hits flagged `direct` by the sim |
| Damage per shot, best single hit | enemy damage only |
| First-shot hits | hit with the first shot of a round, before any ranging |
| Long shots | hits from 120 units or more; also the longest hit |
| Shots to range in | average number of shots at one target before the first hit on it |
| Wind hits | hits fired in wind of 5 or stronger |
| Knockouts | and shots per knockout |
| Own goals | damage dealt to self or teammates |
| Per shell | shots, hits and damage for each shell, giving a favourite shell and a hit rate per shell |

Shots that are not aimed at a tank (Mudslinger walls, smoke, magnets) are left out of hit rate, so using them does not make a player look inaccurate.

**The Marksman grade.** One figure from 0 to 100, built from the last 200 counted shots so it follows current form:

`grade = 100 × (0.40 × hitRate + 0.20 × directRate + 0.15 × firstShotRate + 0.15 × longShare + 0.10 × windHitRate) × trust`

where `longShare` is long-shot hits over all hits, and `trust = min(1, shots / 50)` so ten lucky shots do not give a top grade. Shown as a letter with the number: S 85+, A 70+, B 55+, C 40+, D below. Bots are graded the same way in the admin stats only, as a sanity check that Sharp bots land near A.

**Files:**
- Create: `src/shared/shooting.ts`, `tests/shooting.test.ts`
- Modify: `src/shared/match.ts` (count the new figures where `st.shots++` is today), `src/shared/ranking.ts` (carry them on `ResultPlayer` as `shooting`), `src/server/records.ts` (tables below, `/profile`, `/board?span=marksman`), `src/client/ui/profile.ts`, `src/client/ui/scoreboard.ts`, `src/client/ui/tables.ts`, `src/client/lang/en.ts`

**Interfaces:**
- Produces, in `src/shared/shooting.ts`:
  - `interface Shooting { shots: number; hits: number; direct: number; first: number; firstTries: number; long: number; longest: number; windShots: number; windHits: number; kills: number; own: number; dmg: number; best: number; toRange: number; ranged: number; shells: Record<string, { shots: number; hits: number; dmg: number }> }`
  - `emptyShooting(): Shooting`, `addShooting(a: Shooting, b: Shooting): Shooting`
  - `noteShot(s: Shooting, shot: { weapon: string; aimed: boolean; dealt: number; direct: boolean; distance: number; wind: number; firstOfRound: boolean; killed: number; own: number; triesAtTarget: number }): void`
  - `grade(recent: Shooting): { score: number; letter: 'S'|'A'|'B'|'C'|'D'; trust: number }`
  - `const AIMED: ReadonlySet<string>` (shell ids that count toward hit rate)
- Storage: `CREATE TABLE shooting (id TEXT PRIMARY KEY, total TEXT NOT NULL, recent TEXT NOT NULL)` where `total` is the lifetime `Shooting` as JSON and `recent` is a list of the last 20 matches' `Shooting`, trimmed so their shots sum to at most 200; cleared by `/forget`.

- [ ] **Step 1: Failing tests** in `tests/shooting.test.ts`: a miss raises shots only; a direct hit raises hits and direct; an unaimed shell changes neither shots nor hits but is counted under `shells`; `longest` keeps the maximum; a hit at distance 119 is not long, at 120 is; wind 4.9 is not a wind shot, 5 is; `addShooting` sums everything and takes the max of `longest` and `best`; `grade` of no shots is 0 with letter D; 10 perfect shots grade below 25 (trust 0.2); 200 shots at 50% hits and nothing else grade 20; the weights sum to 1; every letter boundary; the soak test still passes with the new counting.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `shooting.ts`, the counting in `match.ts`, the carry in `resultOf`, and the store.
- [ ] **Step 4: Run** all three shards. Expected: PASS.
- [ ] **Step 5: Show it.** Profile: a "Shooting" section under the rank with the grade, a row of the main figures, and a per-shell table sorted by shots. Results screen: each player's hit rate and direct hits already have columns; add the match's grade for the viewer with an arrow against their running grade. Leaderboards: a "Marksmen" tab sorted by grade, listing only players with 50 or more counted shots.
- [ ] **Step 6: View in the browser** after a real aimed match: figures on the profile equal the sums of the results tables of the matches played.
- [ ] **Step 7: Commit** "Keep shooting statistics for life and grade each player's marksmanship".

## Not in this plan

- Matching quick-match players by rank. It needs rank data in the room directory; worth doing only once there are enough players for a choice of rooms.
- Per-mode ranks. One rank across modes keeps the player count per ladder high.
- Rewards for reaching a tier (paints, medals). Easy to add on top once tiers exist.
