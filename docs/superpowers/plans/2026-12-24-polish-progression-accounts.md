# Shellfall: polish, progression and accounts — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Carry the game from "works and looks good" to "feels finished": check what was never seen, give every screen art, give players a level and a profile that follow their account, teach the shop in the first match, and get ready to go live.

**Architecture:** Rules and numbers stay in `src/shared` as pure functions with tests. Anything a player could gain from faking (experience, level, friends) is decided on the server from the match result the room already reports, and kept in the `Records` object under the player's 16-hex id, which is the same shape for a guest and for an account. Small client-trusted data rides on the login system's own sync of `localStorage` keys.

**Tech Stack:** TypeScript, Vite, Three.js, Vitest, Cloudflare Workers + Durable Objects (SQLite). Pictures: the local image generator (AI-generated, said so wherever they are described).

**Spec:** There is no separate spec. The source is the improvement list agreed in chat on 2026-12-24 ("i want all this idea"), minus sound ("sounds is already ok skip it"), plus the login, admin and saved-user-data system being built in another session ("Admin panel and user login").

## Global Constraints

- Original game: no names, art, levels or look taken from any existing game.
- `src/shared` imports nothing from `three`, the DOM or Workers APIs and never calls `Math.random()` or `Date.now()`.
- Clients never decide outcomes. Experience, level, friends and anything else worth faking are written only by the server.
- Every English string added to `src/client/lang/en.ts` gets its Hebrew in `src/client/lang/he.ts` in the same task.
- Test first: each task's test is written and seen to fail before its code. Before each commit: `npm run typecheck`, the three vitest shards, `npm run build`.
- Commits go to `roadmap-phases-1-5` with no attribution trailer, and are pushed. Nothing is merged to `main` and nothing is deployed without the user's explicit yes.
- Browser checks are done by the agent, never asked of the user.
- Sound is out of scope.
- Leans realistic where a visual choice is open; tanks must stay easy to tell apart.
- Pictures are generated locally, ordinary subjects only, shrunk to WebP in `public/art`, and added to `tests/art.test.ts`.

## What the other session owns, and how this plan sits on it

The login, admin panel and saved user data are built by the session "Admin panel and user login", in this same folder and branch. Its design was settled on 2026-12-24 and its code was not yet written; the names below are what it said it will build, and it will send a note with the final names when its commit lands.

**This plan does not build:** accounts, sign-in, passwords, sessions, bans, the bank, the admin panel, or the syncing of saved data.

**What that session provides, and how this plan uses it:**

| Its part | What it is | Used here for |
|---|---|---|
| Identity | Accounts are made only by an admin. A session token is sent beside the device token (`auth()` → `{ token, session? }`); the server resolves it to a fixed 16-hex account id, the same shape as a guest's id. Guests still play. | Every server table in this plan is keyed by that 16-hex id, so it works for guests and accounts with no change. |
| No carry-over | A guest's device id is **not** linked to the account; table records do not move. | A new account starts at level 1. Experience earned as a guest stays with the guest id. |
| Saved data | The client keeps writing `localStorage`; `src/client/account.ts` pushes an allow-list of keys (`SYNC_KEYS` in `src/shared/account.ts`) and merges them on login by rules in `src/client/sync.ts`. | Client-trusted data added here (tutorial step) is one new `shellfall.*` key, added to `SYNC_KEYS` with a merge rule. |
| Bank | Logged-in players bring their bank into ordinary rooms; a banked match is not ranked. | Experience is still given for banked matches. The tutorial match and campaign levels are set up with `bank: false`. |
| Admin | `/admin`, a standalone page. | Task 9 adds one read route the panel can call for a player's level and experience. |

**Files that session is changing — not to be edited by this plan until its commit is pushed:** `src/server/index.ts`, `room.ts`, `core.ts`, `records.ts`, `directory.ts`, `replays.ts`, `src/shared/match.ts`, `types.ts`, `protocol.ts`, `ranking.ts`, `wrangler.jsonc`, `src/client/net.ts`, `main.ts`, `ui/home.ts`, `ui/lobby.ts`, the language files, `style.css`. Translation keys prefixed `account.*` and migration tag `v6` are its own. This plan adds no Durable Object, so it needs no migration tag.

**Still needed from that session (asked on 2026-12-24):** a server-side way to tell whether a 16-hex id is an account and to read its username, for the friends list in Task 11.

## Corrections to the improvement list

Reading the code for this plan showed three items on the list already exist, so they are checked rather than built: camera shake scaled to the blast (`fx.shakeFrom`), slow motion on the shot that ends a round (`slowLeft`), and tank damage states that scorch, then smoke, then spark and list (`TankModel` `damage`). "Play again" on the results screen already restarts the same room, so "rematch" is done too.

## Review Focus

1. A signed-in player's tutorial step on this device and on their account disagree → the further step wins, so nobody is sent back through steps they finished. (Task 2 test; the merge of stars, medals and records is the login session's)
2. A client reports a fake match result or asks for experience directly → no experience is given; only the room's own result reaches `Records`. (Task 9 test)
3. A match against bots only → half experience, and none at all if the player left before it ended. (Task 8 test)
4. A new player closes the tab mid-tutorial → next visit resumes at the same step and the normal game is never blocked. (Task 13 test)
5. A picture file is missing or slow → the card, tile or portrait still shows its name and works; no layout jump. (Task 5 test)

---

## Phase A — See what was never seen

### Task 1: Verification pass

**Files:** fixes land wherever a fault is found; each fault gets a test in the matching `tests/*.test.ts` first.

- [ ] **Step 1:** In the browser, drive Rover, Manta and Strider in a match and watch wheels turn, fan spin, six legs walk; destroy each and look at its wreck.
- [ ] **Step 2:** Land a shell on a tank and see the "Direct hit +$150" callout; buy the Shield capacitor and see the larger shield; play a sharp bot to under 50 hull and see its mud wall.
- [ ] **Step 3:** Open the map editor and trigger each dialog (restart, open, delete, leave); block clipboard access and see the copy-link dialog; open Privacy and a tournament page.
- [ ] **Step 4:** In a 390×780 and a 740×360 frame, and again in Hebrew: home tabs, shop with pictures, shell rack with thumbnails, results.
- [ ] **Step 5:** Check the three items in "Corrections" really show: shake on a big blast, slow motion on the last shot, smoke at low hull.
- [ ] **Step 6:** For each fault: failing test, fix, green suite, commit. Report faults found and what could not be reproduced (including the one-time lobby selection glitch).

Expected: a written list in the final message of what was seen working, what was fixed, what stays unseen.

---

## Phase B — The seam to accounts

### Task 2: Hook new saved data into the account sync

**Starts after the login session's commit is pushed.**

**Files:**
- Modify: `src/shared/account.ts` (`SYNC_KEYS` gains `'shellfall.tutorial'`), `src/client/sync.ts` (its merge rule), the login session's sync test
- Test: the added cases in that test file

**Interfaces:**
- Consumes: `SYNC_KEYS` and the merge function of `src/client/sync.ts`, with whatever final names that session's note gives.
- Produces: the rule "the further step wins" for `shellfall.tutorial`, where steps are ordered as `STEPS` in `src/shared/tutorial.ts` and `'done'` is last.

- [ ] **Step 1:** Add failing cases: local `'buy'` and account `'fire'` merge to `'buy'`; `'done'` beats every step; an unknown value loses to any known one; the key is in `SYNC_KEYS`.
- [ ] **Step 2:** Run that test file. Expected: FAIL on the new cases only.
- [ ] **Step 3:** Add the key and the rule.
- [ ] **Step 4:** Run it and the full suite. Expected: PASS.
- [ ] **Step 5:** In the browser, sign in on a profile with the tutorial half done, clear local storage, sign in again and see the tutorial resume at the same step. Commit `Sync the tutorial step with the account`.

Review Focus 1 (two devices disagree) is that session's merge rules; this task only adds one rule to them.

---

## Phase C — Art on every screen

### Task 3: Tank portraits in the lobby and on name plates

**Files:**
- Create: `src/client/scene/portrait.ts`
- Modify: `src/client/ui/lobby.ts`, `src/client/style.css`
- Test: `tests/portrait.test.ts`

**Interfaces:**
- Produces: `portraitKey(body: number, color: number, paint: number): string` (pure, the cache key) and `portrait(body: number, color: number, paint?: number): Promise<string>` returning a data URL, drawn once per key from the real model on a small off-screen renderer and cached.

Approach: portraits are rendered from the game's own models, not generated, so they always match the tank in the match and follow colour and paint.

- [ ] **Step 1:** Test `portraitKey`: differs when any of body, colour or paint differs; equal for equal input; a body outside `0..7` gives body 0's key.
- [ ] **Step 2:** Run, see it fail.
- [ ] **Step 3:** Implement. Three-quarter view from the front left, transparent background, 192×128, one shared renderer disposed after 5 s idle. Low quality setting uses 96×64.
- [ ] **Step 4:** Lobby body buttons become a 4×2 grid of cards: portrait above the name, the perk line under the selected one as now. Seats list shows each player's portrait at 40 px.
- [ ] **Step 5:** Browser check at desktop and 390 wide; commit `Show each tank's portrait in the lobby`.

### Task 4: Map thumbnails and mode pictures in the lobby

**Files:**
- Create: `src/shared/mapSketch.ts`, `src/client/ui/mapThumb.ts`
- Modify: `src/client/ui/lobby.ts`, `src/client/ui/art.ts` (kind `'mode'`), `tests/art.test.ts`
- Add: `public/art/mode/<mode>.webp` for each id in `MODES`
- Test: `tests/mapSketch.test.ts`

**Interfaces:**
- Produces: `mapSketch(map: MapId, size: number): Uint8Array` — `size*size` height bytes for a fixed seed, pure, so the thumbnail of a map is always the same picture.
- Produces: `mapThumb(map: MapId): HTMLCanvasElement` — shades the sketch with the map's own ground colours and a sea line.

- [ ] **Step 1:** Tests: same map twice gives equal bytes; two different maps differ; length is `size*size`; an island map has sea (zeros) on its border.
- [ ] **Step 2:** Fail, implement, pass.
- [ ] **Step 3:** The map `<select>` becomes a row of thumbnail buttons (the select stays for screen readers and phones under 380 wide). The mode select gains its picture and description as a header card.
- [ ] **Step 4:** Generate one wide picture per mode with the local generator, in the menu tiles' style; look at each; pack to WebP; extend `tests/art.test.ts` to require one per `MODES` id.
- [ ] **Step 5:** Browser check; commit `Add map thumbnails and mode pictures to the lobby`.

### Task 5: Medals as medals, and pictures that never break the layout

**Files:**
- Modify: `src/client/ui/art.ts`, `src/client/ui/home.ts`, `src/client/ui/scoreboard.ts`, `src/client/style.css`, `tests/art.test.ts`
- Add: `public/art/medal/<id>.webp` for each id in `MEDALS`

- [ ] **Step 1:** Extend `tests/art.test.ts`: one picture per `MEDALS` id; total count updated.
- [ ] **Step 2:** In `picture()`, give every image fixed `width`/`height` attributes and an `onerror` that hides it and adds class `noart` to its parent; test in `tests/art.test.ts` that `art()` of an unknown kind is never requested by any list (ids come only from the shared tables).
- [ ] **Step 3:** Generate one medal per id (invented designs, struck metal on dark velvet, no lettering), check each, pack.
- [ ] **Step 4:** Medal list on the home screen becomes a grid: won medals in colour, the rest dimmed and desaturated with how to win them. A medal won in a match is shown large on the results screen.
- [ ] **Step 5:** Browser check; commit `Draw the medals`.

### Task 6: Results screen with a winner banner

**Files:**
- Modify: `src/client/ui/scoreboard.ts`, `src/client/style.css`, language files
- Test: `tests/results.test.ts` (new pure helper `src/client/ui/results.ts`)

**Interfaces:**
- Consumes: `portrait()` from Task 3; experience line from Task 10 when present (optional, absent until then).
- Produces: `headline(v: MatchView, you: string): { key: string; args: Record<string, string | number>; mood: 'won' | 'lost' | 'draw' }`.

- [ ] **Step 1:** Tests for `headline`: you won; another player won; your team won; a draw; a campaign level with its stars.
- [ ] **Step 2:** Fail, implement, pass.
- [ ] **Step 3:** Layout: a banner with the winner's portrait large, name, and headline; podium and awards below; the three link buttons in one row; "Play again" stays the primary button.
- [ ] **Step 4:** Browser check won and lost, English and Hebrew, phone width; commit `Give the results a winner's banner`.

### Task 7: Loading and joining screens with art

**Files:**
- Modify: `index.html` (splash), `src/client/style.css` (`.joining`), `tests/i18n.test.ts` only if the splash script line changes
- Add: `public/art/key.webp` (one wide key picture, under 90 KB)

- [ ] **Step 1:** Generate the key picture: the game's hill at dusk with tanks in silhouette and one shell arc in the sky, no lettering. Check, pack.
- [ ] **Step 2:** Splash: the picture behind the name with a dark gradient, the progress bar kept. The picture is requested with `fetchpriority="high"` and the splash still shows instantly without it.
- [ ] **Step 3:** The "Joining the room" screen uses the same backdrop.
- [ ] **Step 4:** Measure with the build: first paint must not wait for the picture. Commit `Put art behind the loading screen`.

---

## Phase D — Progression that follows the player

### Task 8: Experience and levels as rules

**Files:**
- Create: `src/shared/level.ts`
- Test: `tests/level.test.ts`

**Interfaces:**
- Produces: `xpFor(r: { place: number; players: number; kills: number; score: number; rivals: 'people' | 'bots'; finished: boolean }): number`
- Produces: `levelOf(xp: number): { level: number; into: number; need: number }`, `MAX_LEVEL = 50`
- Produces: `UNLOCKS: readonly { level: number; kind: 'paint' | 'top' | 'gear'; index: number }[]`

Numbers: 40 for finishing, 60 more for first place, 15 a kill, plus `score / 10` clamped to 0..60. Against bots only: half, rounded down. Not finished: 0. Level `n` to `n+1` costs `100 * n`, so totals are 100, 300, 600, 1000…; level stops at 50.

- [ ] **Step 1: Write the failing tests**

```ts
expect(xpFor({ place: 1, players: 4, kills: 2, score: 300, rivals: 'people', finished: true })).toBe(160)
expect(xpFor({ place: 3, players: 4, kills: 0, score: -90, rivals: 'people', finished: true })).toBe(40)
expect(xpFor({ place: 1, players: 2, kills: 1, score: 2000, rivals: 'bots', finished: true })).toBe(87)
expect(xpFor({ place: 1, players: 2, kills: 5, score: 900, rivals: 'people', finished: false })).toBe(0)
expect(levelOf(0)).toEqual({ level: 1, into: 0, need: 100 })
expect(levelOf(99).level).toBe(1)
expect(levelOf(100)).toEqual({ level: 2, into: 0, need: 200 })
expect(levelOf(599).level).toBe(3)
expect(levelOf(600).level).toBe(4)
expect(levelOf(1e9).level).toBe(50)
expect(levelOf(-5).level).toBe(1)
```

- [ ] **Step 2:** Run, fail. **Step 3:** Implement. **Step 4:** Pass.
- [ ] **Step 5:** `UNLOCKS` moves the paint, turret and hull options that are today opened by played/won/stars counters onto levels, keeping each one's current order; `tests/looks.test.ts` is updated in the same commit and must show that nothing a player has open today becomes locked (a player's starting level is computed from their existing record in Task 9).
- [ ] **Step 6:** Commit `Add experience and levels to the rules`.

### Task 9: The server keeps experience

**Files:**
- Modify: `src/server/records.ts` (table `progress`, write in `write(r)`, route `GET /progress?id=` which the admin panel may also call), `src/server/index.ts` (append route `POST /api/me`), `src/shared/ranking.ts` (`MatchResult` players gain `finished: boolean`)
- Test: `tests/progressStore.test.ts`, additions to `tests/ranking.test.ts`

**Interfaces:**
- Consumes: `xpFor`, `levelOf` (Task 8); the login session's resolution of `{ token, session? }` to a 16-hex id, as the existing token routes use it after its commit.
- Produces: `POST /api/me` with body `auth()` → `{ id, xp, level, into, need, rating, played, won, met: { id: string; name: string; last: number; games: number }[] }`
- Produces: table `progress (id TEXT PRIMARY KEY, xp INTEGER NOT NULL DEFAULT 0)` and `met (id TEXT NOT NULL, other TEXT NOT NULL, name TEXT NOT NULL, games INTEGER NOT NULL, last INTEGER NOT NULL, PRIMARY KEY (id, other))`

- [ ] **Step 1:** Tests: a reported result adds exactly `xpFor(...)` to each human in it and nothing to bots; reporting the same match number twice adds once; a player with a record but no `progress` row starts from `played * 40 + won * 60`; a banked match gives experience though it is not ranked; `met` gains one row per pair of humans and counts repeat games; the public Worker has no route that writes experience.
- [ ] **Step 2:** Fail, implement, pass. The write happens inside the existing `transactionSync`.
- [ ] **Step 3:** `forget` (erase my records) also deletes the player's `progress` and `met` rows, both directions; add that to its existing test.
- [ ] **Step 4:** Commit `Keep experience and recent opponents on the server`.

### Task 10: Profile page, level on show, played-with list

**Files:**
- Create: `src/client/ui/profile.ts`
- Modify: `src/client/ui/home.ts` (level badge beside the name field; a "Profile" tile on the More tab), `src/client/ui/menu.ts` (`TILES.more` gains `'profile'`), `src/client/ui/scoreboard.ts` (experience gained and a level-up line), `src/client/main.ts`, `tests/menu.test.ts`, language files, `public/art/menu/profile.webp`

**Interfaces:**
- Consumes: `POST /api/me` (Task 9), `account()` from `src/client/account.ts`, `portrait()` (Task 3), `headline()` slot (Task 6).
- Produces: `profileScreen(act: { back(): void; invite(id: string): void }): HTMLElement`

- [ ] **Step 1:** Update `tests/menu.test.ts` for the new tile and its strings in both languages; add a test of a pure `levelBar(xp)` → `{ percent, label }`.
- [ ] **Step 2:** Fail, implement.
- [ ] **Step 3:** The page: name and level with a progress bar; rating, played, won; medals grid (Task 5); what unlocks next; "Played with" — the last 20 people, each with games together and an "Invite" button that creates a room and copies its link. When signed out it says the level belongs to this device and that an account keeps it everywhere; when signed in it shows the username and bank from `account()`.
- [ ] **Step 4:** Results screen shows "+N experience" and, on a level-up, the new level and what it opened.
- [ ] **Step 5:** Browser check; commit `Add the profile page and levels on screen`.

### Task 11: Friends (needs accounts)

**Needs the login session's account lookup (asked for).** A friend list is only meaningful for accounts; for guests the "Played with" list of Task 10 stands in.

**Files:** `src/server/records.ts` (table `friends (a TEXT, b TEXT, since INTEGER, accepted INTEGER, PRIMARY KEY (a, b))`, keyed by account ids), routes `POST /api/friends/:id`, `DELETE /api/friends/:id`, `GET /api/friends`; `src/client/ui/profile.ts`.

- [ ] **Step 1:** Tests: adding is mutual only after the other accepts; a guest id is refused; removing removes both directions; a list never exposes an email or anything but name, level and whether they are in a joinable room.
- [ ] **Step 2:** Implement in `Records`; names shown come from the account lookup, never from what a client sends.
- [ ] **Step 3:** Profile page gains "Friends" above "Played with", with "Add" on each played-with row and "Join" when a friend sits in a listed room.
- [ ] **Step 4:** Commit `Add friends`.

---

## Phase E — The first five minutes

### Task 12: An aiming aid for new players

**Files:**
- Modify: `src/shared/weapons.ts` (`arcShare(level, shotsFired?)`), `src/client/game.ts`
- Test: additions to `tests/features.test.ts`

- [ ] **Step 1:** Tests: `arcShare(0, 0)` is `0.45`; it falls by `0.1` a shot to the normal `0.15` at the fourth shot of a player's first match; a player with any finished match gets the normal value; with the Rangefinder the larger of the two applies.
- [ ] **Step 2:** Fail, implement, pass. The aid is drawing only and never changes where a shell lands.
- [ ] **Step 3:** Commit `Show new players more of the arc on their first shots`.

### Task 13: A guided first match that teaches the shop

**Files:**
- Modify: `src/shared/tutorial.ts` (steps `'shop'`, `'buy'`, `'pick'`, `'special'` after `'adjust'`), `src/client/ui/hud.ts`, `src/client/ui/shop.ts`, `src/client/main.ts`, language files
- Test: `tests/tutorial.test.ts`

**Interfaces:**
- Produces: `Snap` gains `bought: number; weapon: string; phase: Phase`; `stepDone` covers the new steps; `resumeAt(saved: string | null): StepId`.

- [ ] **Step 1:** Tests: `'buy'` is done when `bought` rises; `'pick'` when the weapon is no longer `slug`; `'special'` when `fired` rises with a non-slug weapon; `resumeAt` returns the saved step, and the first step for anything unknown; every step has its text in both languages.
- [ ] **Step 2:** Fail, implement, pass.
- [ ] **Step 3:** "How to play" now starts a two-round match against one easy bot with $900, instead of the bare range: round one teaches aiming as today, the shop pointer highlights one affordable shell and the Ready button, round two asks for that shell to be fired. "Skip" is always there and the step is saved in `localStorage` key `shellfall.tutorial`, which Task 2 adds to the account sync. The match is set up with `bank: false`.
- [ ] **Step 4:** Browser play-through start to finish, and once closing the tab mid-way; commit `Teach the shop in a guided first match`.

---

## Phase F — What is left of "heavier hits"

### Task 14: A beat on every kill, and scars that stay

**Files:**
- Create: `src/client/scene/show/beat.ts`
- Modify: `src/client/game.ts`, `src/client/scene/effects.ts`
- Test: `tests/beat.test.ts`

**Interfaces:**
- Produces: `beatFor(e: { kill: boolean; direct: boolean; dmg: number; last: boolean }): { hold: number; rate: number }` — seconds of near-freeze and the playback rate during it; `{ hold: 0, rate: 1 }` for an ordinary hit, and nothing extra when `last` (the round-ending slow motion already runs).

- [ ] **Step 1:** Tests: a kill holds `0.12` s at rate `0.1`; a direct hit of 40 or more holds `0.06` s; a graze holds nothing; `last` holds nothing; reduced-motion setting halves every hold.
- [ ] **Step 2:** Fail, implement, pass; wire into the playback clock beside `slowLeft`.
- [ ] **Step 3:** Blast sites keep a scorch mark and a few pieces of debris until the round ends, capped at 24 marks, none on the low setting.
- [ ] **Step 4:** Browser check that a replay and the kill cam still play at their own speeds; commit `Hold a beat on kills and leave scars on the ground`.

---

## Phase G — Ready to go live (stops before deploying)

### Task 15: Soak, budget and checklist

**Files:**
- Create: `tests/soak.test.ts`
- Modify: `README.md` (a "Going live" section)

- [ ] **Step 1:** `tests/soak.test.ts`: 20 seeded matches of eight bots on every map and mode run to the end with no thrown error, no NaN in any tank, and each finishing inside its round limit.
- [ ] **Step 2:** Record build sizes and add a test-free budget note to the README: script, style, pictures loaded on the home screen. If the home screen pulls more than 400 KB of pictures before interaction, defer the off-tab tiles.
- [ ] **Step 3:** With two browser tabs, play one full online match between two "people" through the local server and note any lag, desync or reconnect fault; fix with tests.
- [ ] **Step 4:** Write the "Going live" section: the exact deploy command, what the login system needs configured first (its secrets and storage, as that session documents them), how to roll back, and the three things only the user can do — approve the deploy, try it on a real phone, and merge to `main`.
- [ ] **Step 5:** Commit `Add a soak test and the going-live checklist`. **Stop here and ask before deploying.**

---

## Order and what waits on whom

The login session is editing many shared files now, so the work that stays clear of them goes first.

| Order | Tasks | Touches files the login session is changing? |
|---|---|---|
| 1 | 1 (verification; a fix in one of its files waits or is handed to it) | only if a fault is there |
| 2 | 8 (levels as rules), 12 (aiming aid), 14 (beat on kills), 6 (results banner, without portraits yet), 7 (loading art) | no |
| — | *wait for the login session's commit and its note of final names* | |
| 3 | 3, 4 (lobby portraits, map thumbnails), 5 (medals) | yes: `lobby.ts`, `home.ts`, `style.css`, language files |
| 4 | 9, 10 (experience on the server, profile page), 2 (tutorial sync), 13 (guided first match) | yes: `records.ts`, `index.ts`, `ranking.ts`, `main.ts`, `home.ts` |
| 5 | 11 (friends) | yes, and needs its account lookup |
| 6 | 15 (soak test, going-live checklist) | reads its setup notes |

## Self-review

- Every item of the improvement list has a task except sound (excluded by the user) and the three found already built (checked in Task 1 Step 5).
- Names used across tasks: `shellfall.tutorial` (13 → 2), `portrait()` (3 → 6, 10), `xpFor`/`levelOf` (8 → 9, 10), `POST /api/me` (9 → 10).
- Each Review Focus line names the task whose test pins it.
