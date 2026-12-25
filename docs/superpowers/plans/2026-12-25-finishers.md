# Finishers and Funny Moments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A player arms a finisher beside Fire; when their shot knocks out an enemy tank, everyone watches a 3-second gag on the wreck (The Hand, Overkill air strike, Anvil and piano), plus two automatic shame moments and a lobby switch that turns it all off.

**Architecture:** The finisher id rides on the existing `fire` action. The shared rules decide at fire time whether the shot earns it and attach `{ kind, tank, t }` to the `shot` effect the server already sends, adding 3 s to that shot's clock; both replay formats carry it. The client turns a finisher kind into a tested, pure timeline of cues and a small scene module acts the cues out. Shame moments are a pure client function of the shot's events.

**Tech Stack:** TypeScript, three.js, Cloudflare Workers Durable Object server, vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-25-finishers-design.md`

## Global Constraints

- Branch `finishers`. Commit after every task; push the branch. Never merge to `main`, never deploy.
- Commit messages are one plain sentence saying what a player or developer now gets, in the style of `git log`. **No trailers of any kind** (no Co-Authored-By).
- A finisher or shame moment changes nothing in damage, money, score, terrain, dice (`m.rngState`) or who wins. Cosmetic bombs dig no craters.
- A finisher lasts at most `FINISH_SECS = 3` seconds and starts `FINISH_LEAD = 0.4` s after the knock-out.
- Event objects use `k` for kind and `t` for time (`e.k === 'death'`, `e.t`).
- All sound is synthesized in `src/client/audio.ts`; add no audio files. Models are code-built with `Builder` (`src/client/scene/build.ts`); add no model files.
- All player-facing text goes through `src/client/lang/en.ts`.
- No named gag, character or sound from an existing game, film or cartoon.
- **This PC hard-resets under load.** One heavy job at a time: never run vitest, a build and a browser together. Never run Blender. Browser checks only through `launch()` in `C:/Users/David/AppData/Local/Temp/claude/s/128691820842/scratchpad/pp/ptxlib.mjs` (draws on the Intel chip); at most one `launch('nvidia')` page, 1280x720 or smaller, and only while the watchdog `C:/Users/David/AppData/Local/Temp/claude/s/463633398312/scratchpad/gpuwatch.sh` is running. If those scratch files are gone, stop and say so; do not improvise a GPU launch.
- Checks: `npm run typecheck`, then `npx vitest run`, then `npx vite build`, one after the other.

## Review Focus

1. **Junk in the fire message** (`finish: 7`, `finish: {}`, a 5,000-character string): the shot fires normally with no finisher, and the match stays keepable as a whole-match replay. → Task 2, Task 3.
2. **Skip, a hidden tab, or a state message arriving mid-finisher:** the gag stops, leaves no meshes or sounds behind, and the wreck is in its end state (flat after The Hand). → Task 7.
3. **The shot kills an enemy and the shooter too:** the finisher still plays on the enemy; no shame moment. → Task 2, Task 10.
4. **A stored round replay or saved match from before this change:** plays as before; a saved match is either accepted or refused cleanly as 'version', never 'differs'. → Task 3.
5. **A flattened wreck when the next round starts or the player rejoins:** the tank stands at full height again. → Task 7.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/shared/finish.ts` (new) | Finisher ids, constants, `Finish` type. Imports nothing from `match.ts`. |
| `src/shared/match.ts` | `Config.fun`, `funOn`, `finishFor`, `botFinisher`, fire action field, shot effect field, clock. |
| `src/shared/replay.ts` | `plain()` keeps `finish`; `ReplayData.shot.finish`, `ReplayData.serious`. |
| `src/server/core.ts` | `buildReplay` copies and renames; bot fire carries a finisher. |
| `src/client/armed.ts` (new) | Which finisher this device has armed (storage). |
| `src/client/finisher.ts` (new) | Pure timelines of cues per finisher. |
| `src/client/shame.ts` (new) | Pure shame detection. |
| `src/client/scene/finishers.ts` (new) | Models and the runner that acts out cues in the scene. |
| `src/client/scene/models.ts` | `setFlat(on)` on a tank model. |
| `src/client/game.ts` | Sends the armed finisher on fire; plays finisher and shame after a shot; toasts. |
| `src/client/ui/hud.ts`, `hud.css` | The finisher chip beside Fire. |
| `src/client/ui/lobby.ts` | "Funny moments" switch. |
| `src/client/audio.ts`, `src/client/lang/en.ts` | Cue sounds; text. |

---

### Task 1: Finisher ids and the Serious mode setting

**Files:**
- Create: `src/shared/finish.ts`
- Modify: `src/shared/match.ts` (`Config`, `case 'config'` beside the `arm` line)
- Test: `tests/finish.test.ts` (new)

**Interfaces:**
- Produces: `FINISHERS = ['hand', 'strike', 'piano'] as const`; `type FinisherId`; `isFinisher(v: unknown): v is FinisherId`; `FINISH_SECS = 3`; `FINISH_LEAD = 0.4`; `interface Finish { kind: FinisherId; tank: string; t: number }` — all from `src/shared/finish.ts`. `Config.fun?: boolean` (absent means on) and `funOn(c: Config): boolean` from `src/shared/match.ts`.

- [ ] **Step 1: Write the failing tests** in `tests/finish.test.ts`. Use the room/match helpers that `tests/match.test.ts` uses to make a lobby with a host `a` and a guest `b`.

```ts
it('knows its three finishers and nothing else', () => {
  expect(FINISHERS).toEqual(['hand', 'strike', 'piano'])
  for (const junk of [undefined, null, 7, {}, 'none', 'HAND', 'x'.repeat(5000)]) expect(isFinisher(junk)).toBe(false)
  expect(isFinisher('piano')).toBe(true)
})
it('has funny moments on unless the host turned them off', () => {
  expect(funOn(m.config)).toBe(true)
  apply(m, 'a', { a: 'config', config: { fun: false } }, 0)
  expect(funOn(m.config)).toBe(false)
  apply(m, 'a', { a: 'config', config: { fun: 'yes' as never } }, 0)   // not a yes/no: ignored
  expect(funOn(m.config)).toBe(false)
})
it('lets only the host change it, and only in the lobby', () => {
  apply(m, 'b', { a: 'config', config: { fun: false } }, 0)
  expect(funOn(m.config)).toBe(true)
})
```

- [ ] **Step 2: Run** `npx vitest run tests/finish.test.ts` — expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/shared/finish.ts` and, in `match.ts`, `fun?: boolean` on `Config`, `export const funOn = (c: Config): boolean => c.fun !== false`, and `if (typeof c.fun === 'boolean') m.config.fun = c.fun` next to the `arm` line.
- [ ] **Step 4: Run** `npx vitest run tests/finish.test.ts` then `npm run typecheck` — expected: PASS, clean.
- [ ] **Step 5: Commit** — "Rooms have a funny moments setting the host can switch off, and the three finishers have names the rules know".

### Task 2: A shot earns a finisher

**Files:**
- Modify: `src/shared/match.ts` (`Action` fire, `Effect` shot, `finishFor`, `case 'fire'`)
- Test: `tests/finish.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: fire action `{ a: 'fire'; aim: Aim; finish?: FinisherId }`; shot effect gains `finish?: Finish`; `finishFor(m: Match, by: string, events: readonly SimEvent[], asked: unknown): Finish | undefined`.

Rule for `finishFor`: undefined unless `funOn(m.config)` and `isFinisher(asked)`. Among `death` events with `e.by === by`, keep those whose tank is a real enemy: not `allied(m, ownerOf(m, e.tank), by)`, and the tank has neither `decoy` nor `target`. Return the **last** such death as `{ kind: asked, tank: e.tank, t: e.t }`. Look the tank up before `award` can change anything it needs, or use data `award` leaves alone.

In `case 'fire'`: call it after `events` is final; when it returns one, `duration` gains `FINISH_SECS` (so `duration = end + 1.5 + (final ? 2.5 : 0) + 3`), and the effect carries `finish`.

- [ ] **Step 1: Write the failing tests.** Build each case with `tests/helpers.ts` (`tank`, `flatWorld`, `aim`) so a slug from `a` lands on the wanted tank with its hp set to 1.

```ts
it('gives the armed finisher to a shot that knocks out an enemy', () => {
  const fx = apply(m, 'a', { a: 'fire', aim: atB, finish: 'hand' }, 1000) as Effect[]
  const shot = fx.find(e => e.e === 'shot')!
  expect(shot.finish).toEqual({ kind: 'hand', tank: 'b', t: deathTime(shot.events, 'b') })
})
it('adds three seconds to that shot and to nothing else', () => {
  const plain = durationOf(fire(matchA(), { aim: atB }))
  const armed = durationOf(fire(matchA(), { aim: atB, finish: 'hand' }))
  expect(armed - plain).toBeCloseTo(3, 3)
  expect(m2.turnEndsAt).toBe(1000 + Math.round(armed * 1000))
})
it.each([
  ['nothing armed', { finish: undefined }],
  ['junk armed', { finish: 7 }], ['junk armed', { finish: {} }], ['junk armed', { finish: 'x'.repeat(5000) }],
])('gives none with %s', (_n, extra) => { expect(shotOf({ aim: atB, ...extra }).finish).toBeUndefined() })
it('gives none when the knocked-out tank is a team-mate, a decoy, a range target or the shooter', () => { /* four set-ups, each expects undefined */ })
it('gives none when the room is in Serious mode', () => { /* config.fun = false */ })
it('plays on the last enemy to die when a shot knocks out two', () => { /* expect finish.tank to be the later death */ })
it('still plays on the enemy when the same shot also knocks out the shooter', () => { /* expect finish.tank === 'b' */ })
it('gives none for a knock-out by a mine or by fire', () => { /* a burn effect has no finish; a later shot's finishFor sees no death by that shot */ })
it('leaves the dice, money and scores exactly as an unarmed shot would', () => {
  const a = after(fire(matchA(), { aim: atB })), b = after(fire(matchA(), { aim: atB, finish: 'strike' }))
  expect(pick(b)).toEqual(pick(a))   // rngState, every player's money, score, kills, every tank's hp and pos
})
```

- [ ] **Step 2: Run** `npx vitest run tests/finish.test.ts` — expected: FAIL.
- [ ] **Step 3: Implement** as described. The junk cases must not throw: the action type says `FinisherId` but the value arrives from a browser.
- [ ] **Step 4: Run** `npx vitest run` and `npm run typecheck` — expected: all pass. `tests/match.test.ts` asserts `turnEndsAt` against `duration`; it must still pass unchanged.
- [ ] **Step 5: Commit** — "A shot that knocks out an enemy tank carries the shooter's armed finisher to every player and holds the next turn back three seconds for it".

### Task 3: Both replay formats carry it

**Files:**
- Modify: `src/shared/replay.ts` (`plain`, `ReplayData`, possibly `RULES_VERSION`), `src/server/core.ts` (`buildReplay`)
- Test: `tests/replays.test.ts`, `tests/matchReplay.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `ReplayData.shot.finish?: Finish` (tank id rewritten to its stand-in), `ReplayData.serious?: true` (present only when `!funOn(m.config)`). `plain()` returns `{ a: 'fire', aim, finish }` when `isFinisher(a.finish)`, and drops any other `finish` value while still returning the fire (never `'no'` because of `finish`).

- [ ] **Step 1: Write the failing tests.**

```ts
// replays.test.ts
it('keeps the finisher in the round replay under the stand-in id', () => {
  const r = buildReplay(m, before, { ...shot, finish: { kind: 'piano', tank: 'b', t: 2.1 } }, 5)
  expect(r.shot.finish).toEqual({ kind: 'piano', tank: 'p2', t: 2.1 })
  expect(JSON.stringify(r)).not.toContain('"b"')
})
it('marks a replay from a Serious room and no other', () => {
  expect(buildReplay(mFun, before, shot, 5).serious).toBeUndefined()
  expect(buildReplay(mSerious, before, shot, 5).serious).toBe(true)
})
// matchReplay.test.ts
it('re-runs a match with an armed knock-out to the same fingerprint, finisher included', () => { /* record, replay, expect ok and the shot effect's finish equal */ })
it('writes down a fire with junk for a finisher as a plain fire, and the match stays keepable', () => { /* finish: 7 → recorded step has no finish, rec.full is false */ })
it('still accepts or cleanly refuses a match saved before finishers', () => { /* a fixture step list without finish: result is ok, or { ok:false, why:'version' } — never 'differs' */ })
```

- [ ] **Step 2: Run** those two files — expected: FAIL.
- [ ] **Step 3: Implement.** The `Shot` type `buildReplay` takes gains the optional field. `looksRight` in `src/client/replayPage.ts` must still accept `v === 1`.
- [ ] **Step 4: Run** `npx vitest run`. If the tripwire at `tests/matchReplay.test.ts:153` fails, raise `RULES_VERSION` to 15 and update that test's expected fingerprint as its comment instructs; otherwise leave 14. Then `npm run typecheck`.
- [ ] **Step 5: Commit** — "The round replay link and a saved whole match both keep the finisher, and a link from a Serious room says so".

### Task 4: Bots finish too

**Files:**
- Modify: `src/shared/match.ts` (`botFinisher`), `src/server/core.ts` (the bot's `this.act(bot, { a: 'fire', aim }, now)` near line 439)
- Test: `tests/finish.test.ts`, `tests/room.test.ts`

**Interfaces:**
- Produces: `botFinisher(m: Match, by: string): FinisherId` = `FINISHERS[(m.round + (tankOf(m, by)?.shots ?? 0)) % 3]`. It reads no dice.

- [ ] **Step 1: Failing tests:** `botFinisher` returns each of the three over three consecutive shots and never touches `m.rngState`; in `room.test.ts`, a bot's fire that knocks out a human produces a shot effect with a `finish`, and the same room in Serious mode produces none.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; the bot's fire becomes `{ a: 'fire', aim, finish: botFinisher(m, bot) }`.
- [ ] **Step 4: Run** `npx vitest run`, `npm run typecheck` — PASS. Commit — "Bots arm a finisher of their own, a different one each shot".

### Task 5: The armed finisher on this device, and the timelines

**Files:**
- Create: `src/client/armed.ts`, `src/client/finisher.ts`
- Test: `tests/armed.test.ts`, `tests/finisherPlan.test.ts` (new)

**Interfaces:**
- Produces:
  - `type Armed = FinisherId | 'none'`; `ARMED_KEY = 'shellfall.finisher'`; `loadArmed(s: Pick<Storage, 'getItem'>): Armed` (default `'hand'`; anything unknown reads as `'hand'`); `saveArmed(s: Pick<Storage, 'setItem'>, a: Armed): void`.
  - `type Cue = 'shadow' | 'hand' | 'slam' | 'lift' | 'flat' | 'plane' | 'bomb' | 'sink' | 'anvil' | 'piano' | 'keys'`
  - `interface FinisherStep { at: number; cue: Cue; secs?: number }` (`at` in seconds from the finisher's start)
  - `finisherPlan(kind: FinisherId, o: { calm: boolean; low: boolean }): FinisherStep[]`, sorted by `at`.
  - `planEnd(steps: FinisherStep[]): number` = latest `at + (secs ?? 0)`.

Timelines (builder tunes times inside the limits the tests set):
- `hand`: `shadow` 0 (0.7 s) → `hand` 0.5 (falls 0.35 s) → `slam` 0.85 → `flat` 0.85 → `lift` 1.5 (0.8 s).
- `strike`: `plane` 0 (2.6 s) → `bomb` × 7 between 0.7 and 2.0 (× 3 when `low`) → `sink` 2.3.
- `piano`: `anvil` 0.1 (falls 0.35 s, lands 0.45) → nothing for at least 0.8 s → `piano` 1.4 (lands 1.8) → `keys` 1.8 (0.9 s).
- `calm`: `hand` is exactly `[{ at: 0, cue: 'flat' }]`; `strike` and `piano` are `[]`.

- [ ] **Step 1: Failing tests.**

```ts
it.each(FINISHERS)('%s fits in three seconds at every quality', k => {
  for (const low of [false, true]) { const p = finisherPlan(k, { calm: false, low }); expect(p.length).toBeGreaterThan(0); expect(planEnd(p)).toBeLessThanOrEqual(3) }
})
it('is sorted by time', () => { for (const k of FINISHERS) { const p = finisherPlan(k, { calm: false, low: false }); expect(p.map(s => s.at)).toEqual([...p.map(s => s.at)].sort((a, b) => a - b)) } })
it('flattens the wreck at the slam, and under reduced motion flattens it with no show', () => {
  const p = finisherPlan('hand', { calm: false, low: false })
  expect(p.find(s => s.cue === 'flat')!.at).toBe(p.find(s => s.cue === 'slam')!.at)
  expect(finisherPlan('hand', { calm: true, low: false })).toEqual([{ at: 0, cue: 'flat' }])
  expect(finisherPlan('strike', { calm: true, low: false })).toEqual([])
  expect(finisherPlan('piano', { calm: true, low: false })).toEqual([])
})
it('drops seven bombs, three on a slow machine, and the sink last', () => { /* counts; sink.at > every bomb.at */ })
it('leaves a beat of silence between the anvil landing and the piano', () => { /* piano.at - (anvil.at + anvil.secs) >= 0.8 */ })
it('remembers the armed finisher and starts on the hand', () => {
  const s = fakeStorage(); expect(loadArmed(s)).toBe('hand')
  saveArmed(s, 'none'); expect(loadArmed(s)).toBe('none')
  s.setItem(ARMED_KEY, 'garbage'); expect(loadArmed(s)).toBe('hand')
})
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** both files, `npm run typecheck` — PASS.
- [ ] **Step 5: Commit** — "Each finisher has a timeline that fits its three seconds, and a device remembers which one is armed".

### Task 6: The chip beside Fire, and the lobby switch

**Files:**
- Modify: `src/client/ui/hud.ts`, `src/client/ui/hud.css`, `src/client/ui/lobby.ts`, `src/client/game.ts` (`fire()` near line 534), `src/client/lang/en.ts`
- Test: `tests/hudBits.test.ts` if the chip's label logic is put in a pure helper; otherwise by eye in Task 7's browser check.

**Interfaces:**
- Consumes: Task 5 (`loadArmed`, `saveArmed`, `Armed`), Task 1 (`funOn`).
- Produces: `game.armed: Armed` (read from storage at start, written on change); `game.fire()` sends `{ a: 'fire', aim, ...(game.armed !== 'none' && funOn(config) ? { finish: game.armed } : {}) }`.

- [ ] **Step 1:** Add text keys: `finisher.title` "Finisher", `finisher.hand` "The Hand", `finisher.strike` "Overkill air strike", `finisher.piano` "Anvil and piano", `finisher.none` "None", `finisher.hint` "Plays on a tank you knock out", `lobby.fun` "Funny moments".
- [ ] **Step 2:** Chip: a button with class `finisher-chip` next to the `fire` button, showing the armed finisher's icon (an inline SVG or emoji-free glyph the builder draws) and an accessible name "Finisher: The Hand". Pressing it opens a four-option menu (three finishers and None) built like the game's existing small menus; choosing one saves and closes. Not rendered when `!funOn(view.config)`.
- [ ] **Step 3:** Lobby: `flip(t('lobby.fun'), v.config.fun !== false, on => config({ fun: on }))` in the `flips` row.
- [ ] **Step 4:** Layout rule: at 844x390 and 390x844 the Fire button keeps its current size and position and the chip does not overlap the shell shelf (checked in Task 7).
- [ ] **Step 5:** `npm run typecheck`, `npx vitest run`, `npx vite build`. Commit — "A chip beside Fire arms a finisher or none, and the lobby has a funny moments switch".

### Task 7: The Hand, end to end

**Files:**
- Create: `src/client/scene/finishers.ts`
- Modify: `src/client/scene/models.ts` (`setFlat`), `src/client/game.ts` (shot handling, death toast, skip, round reset), `src/client/audio.ts`, `src/client/lang/en.ts`
- Test: `tests/finisherPlan.test.ts` (any new pure helper); the rest by eye.

**Interfaces:**
- Consumes: `finisherPlan`, `planEnd`, `Finish`.
- Produces:
  - On a tank model: `setFlat(on: boolean): void` — squashes the wreck to about 0.12 of its height and widens it a little; `false` restores. It must survive `seat()` (which resets position, not scale) and be cleared wherever a tank is rebuilt or revived for a new round and on rejoin.
  - `createFinishers(deps): { play(kind: FinisherId, at: { wreck: THREE.Object3D; flat(): void }, o: { calm: boolean; low: boolean }): number /* seconds it will run */; update(dt: number): void; finish(): void /* jump to the end state and remove everything */; clear(): void }` where `deps` are the scene, the effects object, the camera rig and audio that `game.ts` already holds.
  - `audio.cue(name: Cue, dist: number): void`.
- In `game.ts`, in the shot branch of `handle` after `await run(...)` and before the kill cam / instant replay: if `e.finish` and the wreck's group is visible to this viewer and this is a first showing (not `play.replay`), play it and wait `planEnd` seconds of scene time (respecting `game.setRate` in a whole-match replay); when `instant`, call the end state only (`flat()` for the hand). The kill cam and the instant replay are **not changed**. When a finisher is coming for a tank, wreck it with `setWreck(true, false)` so its turret stays on for the gag.
- Toasts replace the kill toast for that tank: `game.finish.hand` "{by} flattened {name}", `game.finish.strike` "{by} called an air strike on what was left of {name}", `game.finish.piano` "{by} dropped an anvil and a piano on {name}".
- `game.skip()` calls `finishers.finish()`.

- [ ] **Step 1:** `setFlat` and its reset paths. **Step 2:** the hand model (palm-down, five blocky fingers, steel-and-canvas materials, about 9 units wide), the shadow disc, and the runner with `shadow/hand/slam/lift/flat` cues; `slam` uses `fx.pop` or a dust ring, `rig.punch`/`addShake`, never `fx.blast` with terrain. **Step 3:** sounds for those cues from `voice/osc/hiss`. **Step 4:** wire `game.ts`.
- [ ] **Step 5: Checks** — `npm run typecheck`, `npx vitest run`, `npx vite build`, one after another.
- [ ] **Step 6: See it.** Start `npx wrangler dev --port 8803 --persist-to <scratch>/state` in the background and the watchdog; with a puppeteer script built on `ptxlib.mjs` (two players; accounts prac1/prac2, password `practice-pw-772`), set the enemy to low hull, arm The Hand, land a Slug. Take and **open** pictures at: shadow, slam, lifted, and one after the next turn begins. Confirm on the shooter's and the victim's screen: hand hits the wreck not beside it, wreck stays flat, toast reads right, next turn starts after the hand has left, no console errors. Repeat once on a slope and once ending the round (finisher after the slow motion, once only; instant replay unchanged). Press Skip mid-hand: wreck flat, no hand left in the scene. Start the next round: tank at full height. Check the chip and Fire at 844x390 and 390x844. Stop the server and watchdog.
- [ ] **Step 7: Commit** — "The Hand: a huge hand drops on a tank you knocked out and leaves it flat for the round, for every player to watch".

### Task 8: Overkill air strike

**Files:** Modify `src/client/scene/finishers.ts`, `src/client/audio.ts`.

**Interfaces:** Consumes the runner from Task 7; adds cues `plane`, `bomb`, `sink`.

- [ ] **Step 1:** A slow propeller plane (code-built: fuselage, straight wing, spinning prop disc) crossing about 30 units above the wreck over the `plane` cue's seconds; each `bomb` cue drops a small bomb that lands on the wreck with `fx.pop` and smoke (no `fx.blast` terrain, no crater); `sink` drops a kitchen sink that bounces once. Engine drone, falling whistles, small bangs, a clank.
- [ ] **Step 2:** Checks as Task 7 Step 5.
- [ ] **Step 3: See it** as Task 7 Step 6 (flat ground and slope; shooter and victim): every bomb lands on the wreck, the ground is unchanged afterwards (compare a picture before and after), the plane is gone by 3 s.
- [ ] **Step 4: Commit** — "Overkill air strike: a slow plane bombs a tank that is already out, and ends with the kitchen sink".

### Task 9: Anvil and piano

**Files:** Modify `src/client/scene/finishers.ts`, `src/client/audio.ts`.

- [ ] **Step 1:** Cues `anvil` (drops, lands with a clang, stays), `piano` (an upright piano lands on the anvil and breaks to a slump), `keys` (white and black keys scatter and fall with gravity). The wrong chord is three clashing notes from `osc`.
- [ ] **Step 2:** Checks. **Step 3: See it** — the silence between anvil and piano reads as a pause; nothing is left in the scene after 3 s except, if the builder chooses, the anvil on the wreck until the round ends (then cleared with the wreck).
- [ ] **Step 4: Commit** — "Anvil and piano: an anvil, a pause, then a piano with the wrong chord".

### Task 10: Shame moments

**Files:**
- Create: `src/client/shame.ts`
- Modify: `src/client/game.ts`, `src/client/scene/finishers.ts` (tumbleweed), `src/client/audio.ts`, `src/client/lang/en.ts`, `src/client/replayPage.ts` (reads `serious`)
- Test: `tests/shame.test.ts` (new)

**Interfaces:**
- Produces: `MILES_OFF = 54`; `shameOf(shot: { shooter: string; aim: Aim; events: readonly SimEvent[]; finish?: Finish; spot?: unknown }, tanks: readonly { id: string; pos: Vec3; alive: boolean; decoy?: string; target?: boolean }[], fun: boolean): 'own' | 'miles' | null`.

Rules: `null` when `!fun`, when the shot has a `finish`, when it is a Spotting Round, or when `aim.weapon` is in `UNAIMED` (`src/shared/shooting.ts`). `'own'` when a `hit` event has `tank === by === shooter` with `dmg > 0`. Else `'miles'` when there is a `miss` event, or there is at least one `blast` and every blast is more than `MILES_OFF` (horizontal distance) from every living tank other than the shooter's (decoys and targets count as tanks to hit). Else `null`.

- [ ] **Step 1: Failing tests** — one per rule above, plus: own goal wins over miles; a shot that kills an enemy with a finisher gives `null` even if it also hit the shooter; a blast 53 away is not miles, 55 away is; no other tanks alive gives `null`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** `shameOf`. **Step 4: Run** — PASS.
- [ ] **Step 5: Wire.** After a shot's first showing with no finisher: `'own'` → `fx.number` "Own goal" over the shooter's tank and a four-note falling trombone; `'miles'` → a tumbleweed (a wire ball) rolls past the shooter's tank for about 2 s and a cricket chirps. Nothing under reduced motion except the text. No change to the server clock: both fit in the existing 1.5 s tail or run on harmlessly into the next turn without blocking the queue. `fun` comes from `funOn(view.config)` in a room and from `!replay.serious` on the replay page.
- [ ] **Step 6:** Checks, then **see it**: fire straight up with a Slug to hit yourself; fire a Slug off the map. Open the pictures.
- [ ] **Step 7: Commit** — "Hitting your own tank gets a sad trombone, and a shot that lands miles from anyone gets a tumbleweed".

### Task 11: Whole-feature play-test

- [ ] **Step 1:** With the server and watchdog running, in real matches: all three finishers from the shooter's and the victim's screens; a bot finishing a human; a two-kill shot; a round-ending kill; the shared round-replay link (finisher shows once); a saved whole-match replay at 1x and 4x and with a jump past a finisher (wreck flat after the jump); Serious mode on (no chip, no finisher, no shame, and its replay link shows no shame); reduced motion (`prefers-reduced-motion` emulated): toast only, hand wreck flat; phone sizes 844x390 and 390x844.
- [ ] **Step 2:** Read the browser console and the wrangler log for errors.
- [ ] **Step 3:** Fix what is found (each fix with a test where a pure module is involved), re-run the three checks, commit and push. Report what was seen, with picture paths, and what was not checked.
