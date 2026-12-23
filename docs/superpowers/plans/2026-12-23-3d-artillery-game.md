# Shellfall (3D online artillery game) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser 3D turn-based artillery game for 2–8 humans/bots in private rooms, with the server deciding every outcome.

**Architecture:** A deterministic, seeded simulation in `src/shared` is the only place game rules live. A Cloudflare Durable Object per room runs it and broadcasts an event timeline plus resulting state over WebSocket; the Three.js client only renders state and replays timelines. The Worker also serves the built client as static assets.

**Tech Stack:** TypeScript, Vite, Three.js, Vitest, Cloudflare Workers + Durable Objects (hibernatable WebSockets), Wrangler.

**Spec:** `docs/superpowers/specs/2026-12-23-3d-artillery-game-design.md`

## Global Constraints

- Original game: no names, art, levels or look taken from any existing game. Title "Shellfall"; weapon names exactly as in the spec.
- No downloaded assets: every model is built in code from Three.js geometry; every sound is synthesised with WebAudio.
- `src/shared` imports nothing from `three`, the DOM, or Workers APIs, and never calls `Math.random()` or `Date.now()`; randomness comes only from the `Rng` passed in.
- Clients never compute outcomes. Every client message is validated on the server; invalid ones are dropped silently.
- 2–8 seats per room; no accounts; room code is 5 uppercase letters.
- Must be playable with mouse+keyboard and with touch.
- No git commits are part of this plan (the folder is not a repository and the user has not asked for one).
- Deploying to Cloudflare is not part of this plan; it needs the user's go-ahead.

## Review Focus

1. A player closes the tab on their turn → the turn timer expires and the turn is skipped; the match never stalls. (Task 5 test)
2. A shot flies off the map or straight up at power 100 → the shot ends with a `miss` event within 20 s of sim time; no infinite loop. (Task 3 test)
3. The last two tanks die from the same blast → the round ends as a draw with no survivor bonus and the match continues. (Task 4 test)
4. A client sends a purchase it cannot afford, a weapon it does not own, power 9999, or `NaN` aim → rejected, state unchanged. (Task 4 test)
5. The host leaves the lobby or the match → the next connected human becomes host; a room with no humans for 10 minutes deletes its storage. (Task 5 test)

---

## File structure

```
package.json  tsconfig.json  vite.config.ts  vitest.config.ts  wrangler.jsonc  index.html
src/shared/rng.ts        seeded PRNG
src/shared/types.ts      all shared data types
src/shared/constants.ts  physics + economy numbers
src/shared/terrain.ts    heightmap generation, sampling, deformation
src/shared/weapons.ts    weapon and item definitions
src/shared/sim.ts        resolveShot: ballistics, blasts, damage, falling
src/shared/match.ts      match state machine (lobby → rounds → shop → end)
src/shared/bot.ts        bot aiming and shopping
src/shared/protocol.ts   ClientMsg / ServerMsg
src/server/index.ts      Worker: routes, room creation, static assets
src/server/room.ts       Room Durable Object
src/client/main.ts       boot, screen switching
src/client/net.ts        WebSocket client with reconnect
src/client/store.ts      client copy of match view + subscribe
src/client/scene/stage.ts     renderer, lights, sky, resize, render loop
src/client/scene/terrainMesh.ts  heightmap → mesh, partial updates
src/client/scene/models.ts    tank variants, shells, shield, parachute, debris
src/client/scene/effects.ts   particles, trails, fire, screen shake
src/client/scene/camera.ts    orbit / follow / free modes
src/client/scene/playback.ts  replays a SimEvent timeline
src/client/ui/*.ts       home, lobby, hud, shop, scoreboard, chat (DOM)
src/client/input.ts      keyboard, mouse, touch → aim changes
src/client/audio.ts      synthesised sounds
src/client/style.css
tests/*.test.ts          one per shared module + room
```

---

### Task 1: Project scaffold and shared foundations

**Files:** Create `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `wrangler.jsonc`, `index.html`, `src/shared/rng.ts`, `src/shared/types.ts`, `src/shared/constants.ts`, `tests/rng.test.ts`

**Interfaces — Produces:**

```ts
// rng.ts
export interface Rng { next(): number; range(a: number, b: number): number; int(a: number, b: number): number; state(): number }
export function makeRng(seed: number): Rng            // mulberry32; state() lets the room persist and resume it

// types.ts  (y is up; world is WORLD×WORLD centred on origin)
export type Vec3 = { x: number; y: number; z: number }
export type WeaponId = 'slug'|'heavy'|'scatter'|'burrower'|'mud'|'skipper'|'ember'|'roller'|'airburst'|'lance'|'quake'|'sunfall'
export type ItemId = 'shield'|'chute'|'fuel'|'repair'
export interface Terrain { n: number; cell: number; h: Float32Array }   // n×n samples, index z*n+x
export interface Tank { id: string; pos: Vec3; hp: number; shield: number; chutes: number; fuel: number; alive: boolean; heading: number; elevation: number; power: number; weapon: WeaponId }
export interface Player { id: string; name: string; color: number; body: 0|1|2|3; bot: 0|1|2|3; connected: boolean; money: number; score: number; kills: number; ammo: Record<WeaponId, number>; items: Record<ItemId, number> }
export interface Aim { heading: number; elevation: number; power: number; weapon: WeaponId }
export type SimEvent =
  | { k: 'path'; t: number; id: number; kind: WeaponId|'frag'; dt: number; pts: number[] }   // flat xyz
  | { k: 'blast'; t: number; pos: Vec3; r: number; kind: WeaponId|'frag' }
  | { k: 'terrain'; t: number; x0: number; z0: number; w: number; d: number; h: number[] }   // new heights for a patch
  | { k: 'fire'; t: number; cells: number[]; dur: number }
  | { k: 'hit'; t: number; tank: string; dmg: number; hp: number; shield: number; by: string }
  | { k: 'fall'; t: number; tank: string; to: Vec3; chute: boolean }
  | { k: 'death'; t: number; tank: string; by: string }
  | { k: 'miss'; t: number }
```

`constants.ts` values: `WORLD=256`, `GRID=129`, `CELL=2`, `GRAVITY=30`, `SIM_DT=1/60`, `MAX_SPEED=90` (at power 100), `MAX_SIM_TIME=20`, `WIND_MAX=8` (acceleration), `TANK_HP=100`, `TANK_RADIUS=2.5`, `FALL_FREE=3`, `FALL_DMG_PER_UNIT=3`, `FUEL_PER_UNIT=1`, `MAX_SLOPE_DRIVE=1.2`, `START_MONEY=1500`, `MONEY_PER_DMG=4`, `KILL_BONUS=600`, `SURVIVE_BONUS=400`, `SELF_DMG_PENALTY=4` per point, elevation range 5–89°, power range 5–100.

- [ ] Step 1: Write `tests/rng.test.ts`: same seed → identical first 1000 values; `makeRng(s)` advanced 10 times then `makeRng(state())` continues identically; `int(1,6)` stays in [1,6] over 10 000 draws.
- [ ] Step 2: Create config files. `package.json` scripts: `dev` (`vite build --watch` + `wrangler dev` via `concurrently`), `build` (`vite build`), `test` (`vitest run`), `typecheck` (`tsc --noEmit`). `wrangler.jsonc`: `main: src/server/index.ts`, `assets: { directory: dist, binding: ASSETS, not_found_handling: single-page-application }`, Durable Object binding `ROOM` → class `Room`, migration `new_sqlite_classes: ["Room"]`, current `compatibility_date`.
- [ ] Step 3: Run `npm install`, then `npm test` → rng test fails (module missing).
- [ ] Step 4: Implement `rng.ts`, `types.ts`, `constants.ts`.
- [ ] Step 5: `npm test` and `npm run typecheck` → pass.

### Task 2: Terrain

**Files:** Create `src/shared/terrain.ts`, `tests/terrain.test.ts`

**Interfaces — Produces:**

```ts
export function generateTerrain(rng: Rng): Terrain                    // GRID×GRID; layered value noise; heights 4..70; edges fall to ~6
export function heightAt(t: Terrain, x: number, z: number): number    // bilinear; clamps outside the map
export function normalAt(t: Terrain, x: number, z: number): Vec3
export function inBounds(x: number, z: number): boolean
export interface Patch { x0: number; z0: number; w: number; d: number; h: number[] }
export function crater(t: Terrain, x: number, z: number, r: number, depth: number): Patch   // smooth bowl, floor at y=1
export function mound(t: Terrain, x: number, z: number, r: number, height: number): Patch   // cap at y=90
export function flatten(t: Terrain, x: number, z: number, r: number): void                  // spawn pads
export function applyPatch(t: Terrain, p: Patch): void                                      // client side
```

- [ ] Step 1: Tests: same seed → identical `h`; all heights within 1..90; `heightAt` at a grid sample equals the stored value and at a cell midpoint equals the mean of its 4 corners; `crater` lowers the centre by `depth` (±5%) and changes nothing beyond `r`; `crater` never goes below 1; the returned `Patch` applied to a copy of the original terrain reproduces the mutated terrain exactly; `heightAt` far outside the map returns a finite number.
- [ ] Step 2: Run → fail. Step 3: Implement. Step 4: Run → pass.

### Task 3: Weapons and shot resolution

**Files:** Create `src/shared/weapons.ts`, `src/shared/sim.ts`, `tests/sim.test.ts`

**Interfaces — Consumes:** Task 1 types, Task 2 terrain functions.
**Produces:**

```ts
// weapons.ts
export interface WeaponDef { id: WeaponId; name: string; price: number; pack: number; blast: number; dmg: number; dig: number; desc: string }
export const WEAPONS: Record<WeaponId, WeaponDef>
export interface ItemDef { id: ItemId; name: string; price: number; pack: number; desc: string }
export const ITEMS: Record<ItemId, ItemDef>

// sim.ts
export interface World { terrain: Terrain; tanks: Tank[]; wind: Vec3 }
export function muzzle(tank: Tank): Vec3                                   // barrel tip for tank's heading/elevation
export function resolveShot(w: World, shooterId: string, aim: Aim, rng: Rng): SimEvent[]   // mutates w; events sorted by t
export function settleTanks(w: World, t: number, by: string): SimEvent[]   // drop tanks to ground, fall damage / chute use
export function driveTank(w: World, tankId: string, dx: number, dz: number): boolean  // spends fuel; false if blocked
```

Weapon table (name / price per pack / pack size / blast radius / max damage / dig depth):

| id | name | price | pack | blast | dmg | dig | behaviour |
|---|---|---|---|---|---|---|---|
| slug | Slug | 0 | ∞ | 7 | 30 | 4 | plain shell |
| heavy | Heavy Slug | 400 | 3 | 12 | 50 | 7 | plain shell |
| scatter | Scatter Pack | 700 | 2 | 6 | 22 | 3 | at apex splits into 5 `frag` shells with ±12% velocity spread |
| burrower | Burrower | 500 | 3 | 5 | 35 | 16 | narrow deep crater (dig radius = blast) |
| mud | Mudslinger | 300 | 3 | 11 | 0 | −9 | raises a mound; a buried tank is lifted to the new surface |
| skipper | Skipper | 600 | 3 | 8 | 34 | 4 | bounces twice (restitution 0.6 about the terrain normal), explodes on 3rd contact or on a direct tank hit |
| ember | Ember Pot | 800 | 2 | 4 | 10 | 0 | fire spreads from impact to up to 40 lower neighbouring cells; 12 dmg to any tank standing in it now and again at the start of that tank's next turn |
| roller | Roller | 600 | 3 | 9 | 40 | 5 | on landing rolls downhill until a local minimum, a tank, or 6 s, then explodes |
| airburst | Airburst | 900 | 2 | 6 | 20 | 3 | detonates 25 units above ground on the way down; 7 `frag` shells fall in a 14-unit ring |
| lance | Lance | 700 | 3 | 5 | 45 | 3 | speed ×2.2, ignores wind, gravity ×0.25 |
| quake | Quake | 1000 | 1 | 30 | 12 | 5 | wide shallow crater |
| sunfall | Sunfall | 2500 | 1 | 32 | 95 | 18 | huge blast |

Items: Shield 500/1 (+60 absorb, soaks damage before HP), Parachute 200/2 (cancels one fall's damage), Fuel 150/1 (+30 units of driving), Repair Kit 400/1 (+40 HP up to 100, applied at round start).

Rules: integration is semi-implicit Euler at `SIM_DT`; `path` points are recorded every 3rd step. A shell hits when it goes below `heightAt` or within `TANK_RADIUS` of a living tank other than the shooter during the first 0.25 s. Damage is `dmg × (1 − dist/blast)²` rounded, to every living tank within `blast`, shooter included. After every blast call `settleTanks`. A shell outside the map by more than 40 units, or older than `MAX_SIM_TIME`, ends with `miss`.

- [ ] Step 1: Tests (flat terrain helper at y=10, no wind unless stated):
  - 45° at power 50 from the origin lands at range `v²/g` ± 3 units along the heading.
  - Wind +x moves the landing point toward +x; `lance` lands at the same point with and without wind.
  - A slug landing on a tank emits `hit` with dmg 28–30 and `blast`, `terrain` events at the same `t`; a tank 6.9 units away takes 1 or less.
  - Shield 60 absorbs a 30 hit: hp stays 100, shield 30.
  - Digging the ground under a tank by 10 emits `fall` and a `hit` of `(10−3)×3=21`; with a chute the hit is absent and `chutes` drops by one.
  - `scatter` produces exactly 6 `path` events and 5 `blast` events; `airburst` 8 and 7.
  - `skipper` path has two velocity reversals before its `blast`.
  - `mud` raises the centre height by ~9 and deals no damage.
  - Elevation 89° power 100 with strong wind, and a shot aimed off the map edge, both terminate and end with `miss` or a `blast`, with the last event `t` ≤ `MAX_SIM_TIME` + 8.
  - Killing a tank emits `death` once and sets `alive=false`; a dead tank takes no further `hit`.
  - Same world + same seed → deep-equal event lists.
  - Events are non-decreasing in `t`.
- [ ] Step 2: Run → fail. Step 3: Implement `weapons.ts`, then `sim.ts`. Step 4: Run → pass.

### Task 4: Match state machine and bots

**Files:** Create `src/shared/match.ts`, `src/shared/bot.ts`, `src/shared/protocol.ts`, `tests/match.test.ts`, `tests/bot.test.ts`

**Interfaces — Consumes:** `resolveShot`, `settleTanks`, `driveTank`, `generateTerrain`, `flatten`, `WEAPONS`, `ITEMS`.
**Produces:**

```ts
// match.ts
export interface Config { rounds: number; turnSecs: number }            // rounds 3..10 (default 5); turnSecs 15..90 (default 40)
export type Phase = 'lobby'|'playing'|'resolving'|'shop'|'over'
export interface Match { code: string; phase: Phase; config: Config; hostId: string; players: Player[]; world: World|null; round: number; order: string[]; turn: number; turnEndsAt: number; fires: { cells: number[]; turnsLeft: number }[]; ready: string[]; rngState: number; seed: number }
export type Action =
  | { a: 'join'; id: string; name: string } | { a: 'leave'; id: string } | { a: 'connected'; id: string; on: boolean }
  | { a: 'setup'; name?: string; color?: number; body?: number }
  | { a: 'config'; config: Partial<Config> } | { a: 'addBot'; skill: 1|2|3 } | { a: 'kick'; target: string }
  | { a: 'start' } | { a: 'aim'; aim: Aim } | { a: 'drive'; dx: number; dz: number } | { a: 'fire'; aim: Aim }
  | { a: 'buy'; item: WeaponId|ItemId } | { a: 'ready' } | { a: 'timeout' } | { a: 'resolved' } | { a: 'rematch' }
export type Effect =
  | { e: 'state' } | { e: 'shot'; shooter: string; aim: Aim; events: SimEvent[]; duration: number }
  | { e: 'aim'; id: string; aim: Aim } | { e: 'moved'; id: string; pos: Vec3 } | { e: 'reject'; to: string; why: string }
export function createMatch(code: string, seed: number): Match
export function apply(m: Match, by: string, action: Action, now: number): Effect[]   // only entry point; mutates m
export function currentPlayerId(m: Match): string | null
export function publicView(m: Match): MatchView          // everything except rngState/seed; terrain heights as number[]

// bot.ts
export function botAim(m: Match, botId: string, rng: Rng): Aim      // picks nearest living enemy, searches power at 2–3 elevations by dry-running ballistics, adds error by skill (3: ±1.5%, 2: ±5%, 1: ±12%)
export function botShop(m: Match, botId: string): (WeaponId|ItemId)[]

// protocol.ts
export type ClientMsg = { t: 'hello'; token: string; name: string } | { t: 'act'; action: Action } | { t: 'chat'; text: string } | { t: 'ping' }
export type ServerMsg = { t: 'welcome'; you: string; view: MatchView } | { t: 'state'; view: MatchView } | { t: 'fx'; effect: Effect } | { t: 'chat'; from: string; name: string; text: string } | { t: 'error'; why: string } | { t: 'pong' }
```

Rules: lobby holds max 8 players; first human is host; only the host may `config`, `addBot`, `kick`, `start`, `rematch`; `start` needs ≥2 players. Round start: new terrain from the match rng, tanks spread evenly on a ring of radius 85 with random rotation, `flatten` under each, wind random direction with strength 0..`WIND_MAX`, Repair Kits consumed, order shuffled. `fire` is only accepted from the current player in phase `playing`; it validates aim ranges and ammo, decrements ammo (not for `slug`), runs `resolveShot`, awards money and score (score = damage dealt to others + 100 per kill − self damage), sets phase `resolving` and returns a `shot` effect whose `duration` is the last event time + 1.5 s. `resolved` (sent by the room after that duration) burns tanks in fire, advances to the next living player, or ends the round. End of round: `SURVIVE_BONUS` to a sole survivor; none on a draw; then `shop` (or `over` after the last round). Shop ends when every connected human is `ready` (bots buy instantly via `botShop`) or after 45 s. `timeout` skips the current turn. A disconnected player's turn is skipped immediately. `leave`/disconnect of the host passes host to the next connected human. Name is trimmed to 16 chars, chat to 200.

- [ ] Step 1: `tests/match.test.ts`:
  - join 2 players, `start` by non-host → `reject`; by host → phase `playing`, 2 living tanks on the ground, 9th join rejected.
  - `fire` by the non-current player → `reject`, state unchanged.
  - `fire` with power 9999, `NaN` heading, an unowned weapon → `reject`, ammo unchanged.
  - valid `fire` → one `shot` effect, phase `resolving`; `resolved` → next player's turn.
  - `timeout` → turn passes, no shot.
  - a shot killing the only other tank → after `resolved` phase is `shop`, survivor money rose by `SURVIVE_BONUS` + damage money.
  - two tanks placed side by side, last two alive, both killed by one blast → round ends, nobody gets `SURVIVE_BONUS`, phase `shop`.
  - `buy` over budget → `reject`, money unchanged; valid `buy` of `heavy` adds 3 ammo and subtracts 400.
  - all humans `ready` → next round `playing` with a different terrain; after `config.rounds` rounds → `over`; `rematch` → `lobby` with scores reset.
  - host `leave` → `hostId` is the other human.
  - a full 3-round match of 4 skill-3 bots driven only by `botAim`/`apply` finishes in under 400 turns with exactly one top score or a tie.
- [ ] Step 2: `tests/bot.test.ts`: on flat terrain, no wind, a skill-3 bot's shot lands within 8 units of a target 100 units away; returned aim is always inside valid ranges and uses a weapon with ammo.
- [ ] Step 3: Run → fail. Step 4: Implement. Step 5: Run → pass.

### Task 5: Worker and Room Durable Object

**Files:** Create `src/server/index.ts`, `src/server/room.ts`, `tests/room.test.ts`

**Interfaces — Consumes:** `createMatch`, `apply`, `publicView`, `botAim`, `botShop`, `ClientMsg`, `ServerMsg`.
**Produces:** HTTP `POST /api/rooms` → `{ code }` (5 random uppercase letters, no I/O); `GET /api/rooms/:code` → `{ exists: boolean }`; `GET /ws/:code` → WebSocket upgrade to the room; everything else → `env.ASSETS`.

Room behaviour: uses `ctx.acceptWebSocket` with the player id as the tag; first message must be `hello` (token is the reconnect identity; player id is a hash of it so tokens are never broadcast). Every `act` goes through `apply`; `state` effects broadcast `publicView`; other effects broadcast as `fx`; `reject` goes only to its target. The match is saved to storage after each applied action. One Durable Object alarm drives all timing: turn timeout, the `resolved` delay after a shot, the 45 s shop limit, bot turns (bot acts 1.5 s after its turn begins), and room cleanup (no connected humans for 10 minutes → `storage.deleteAll()`). On `webSocketClose` send `connected:false`; on reconnect with the same token send `welcome` with the full view. Messages over 2 KB or more than 20 per second per socket are dropped. The room logic that does not touch Workers APIs lives in a `RoomCore` class taking `{ send(id,msg), broadcast(msg), setAlarm(ms), save(match) }` so it is testable in plain Vitest.

- [ ] Step 1: `tests/room.test.ts` against `RoomCore` with fake transport and manual clock:
  - two `hello`s → both receive `welcome`; first is host.
  - a shot → both receive `fx` shot; advancing the clock by its duration → `state` with the next player's turn.
  - current player disconnects → turn passes immediately; clock + `turnSecs` with an idle connected player → turn passes.
  - reconnect with the same token → `welcome` with the same player id and money.
  - host disconnects in lobby → other human is host.
  - a bot seat takes its turn by itself 1.5 s after its turn starts.
  - no humans connected for 10 minutes → `save` target cleared.
  - a non-JSON message and a 5 KB message are ignored without throwing.
- [ ] Step 2: Run → fail. Step 3: Implement `RoomCore`, the `Room` Durable Object wrapper, and the Worker router. Step 4: Run → pass; `npm run typecheck` passes.
- [ ] Step 5: `npx wrangler dev` starts; `curl -X POST localhost:8787/api/rooms` returns a code.

### Task 6: Client shell, networking and lobby

**Files:** Create `src/client/main.ts`, `net.ts`, `store.ts`, `ui/home.ts`, `ui/lobby.ts`, `ui/chat.ts`, `style.css`; modify `index.html`

**Interfaces — Produces:**

```ts
// net.ts
export function connect(code: string, name: string, on: (m: ServerMsg) => void): { send(m: ClientMsg): void; act(a: Action): void; close(): void }   // token in localStorage; auto-reconnect with backoff 0.5→8 s
// store.ts
export const store: { view: MatchView | null; you: string; subscribe(fn: () => void): () => void; set(v: MatchView): void; onFx(fn: (e: Effect) => void): () => void }
```

Screens: home (name field, "Create room", "Join" with code; `/r/ABCDE` URLs open the join flow directly), lobby (seat list with colour and tank-body pickers, host controls for rounds / turn time / add bot with skill / kick, copy-link button, start), chat panel. Visual language per the spec: dark background, neon accents; invoke the `frontend-design` skill before styling.

- [ ] Step 1: Implement. Step 2: With `npm run dev`, open two browser windows, create a room in one, join by link in the other; both see each other, host can add a bot and change settings, chat works, reloading a window rejoins the same seat.

### Task 7: 3D stage, terrain and models

**Files:** Create `src/client/scene/stage.ts`, `terrainMesh.ts`, `models.ts`, `camera.ts`

**Interfaces — Produces:**

```ts
export function createStage(canvas: HTMLCanvasElement): { scene: THREE.Scene; camera: THREE.PerspectiveCamera; onFrame(fn: (dt: number) => void): void; dispose(): void }
export function createTerrainMesh(t: Terrain): { mesh: THREE.Mesh; applyPatch(p: Patch): void; rebuild(t: Terrain): void }   // flat-shaded, vertex colours by height and slope; a water/void plane at y=0
export function buildTank(body: 0|1|2|3, color: number): { group: THREE.Group; setAim(heading: number, elevation: number): void; setShield(on: boolean): void; setChute(on: boolean): void }
export function buildShell(kind: WeaponId | 'frag'): THREE.Object3D
export function buildDebris(color: number): THREE.Object3D[]
export function createCameraRig(camera: THREE.PerspectiveCamera, dom: HTMLElement): { mode(m: 'orbit'|'follow'|'free'): void; target(v: Vec3): void; follow(o: THREE.Object3D | null): void; update(dt: number): void }
```

Models, all from primitives and extruded shapes, each with hull, separate turret that yaws, barrel that pitches, treads, and emissive accent strips in the player colour: body 0 "Wedge" (low sloped hull), 1 "Crawler" (wide, six wheels), 2 "Hover" (no treads, glowing underside ring, bobs), 3 "Walker" (four short legs). Shells differ by weapon in shape and glow colour. Shield is a translucent fresnel dome; parachute a segmented canopy with lines. Sky: gradient dome with stars and a low sun; fog matched to the horizon colour. Shadows from one directional light.

- [ ] Step 1: Implement, plus a `?gallery` URL mode in `main.ts` that shows a generated terrain and the four tank bodies in eight colours with a slowly sweeping aim.
- [ ] Step 2: Open `/?gallery`: terrain renders with readable height shading, four distinct tanks, turret and barrel move, ≥50 fps on the dev machine, canvas fills the window after resize.

### Task 8: Gameplay — HUD, input, playback, effects, shop, audio

**Files:** Create `src/client/scene/playback.ts`, `scene/effects.ts`, `input.ts`, `audio.ts`, `ui/hud.ts`, `ui/shop.ts`, `ui/scoreboard.ts`, `src/client/game.ts`; modify `main.ts`

**Interfaces — Consumes:** everything from Tasks 6–7.
**Produces:**

```ts
export function playShot(ctx: GameCtx, events: SimEvent[]): Promise<void>   // moves shells along `path` points (interpolated), spawns blasts, applies `terrain` patches at their `t`, animates falls, deaths, fire
export function createEffects(scene: THREE.Scene): { blast(pos: Vec3, r: number, kind: string): void; trail(obj: THREE.Object3D, color: number): void; fire(cells: number[], dur: number): void; debris(pos: Vec3, color: number): void; shake(amount: number): void; update(dt: number): void }
export const audio: { fire(): void; blast(size: number): void; hit(): void; fall(): void; buy(): void; turn(): void; win(): void; setMuted(m: boolean): void }
```

HUD: wind arrow (3D compass + strength), turn banner with countdown, player strip (name, HP bar, shield, score), your panel (heading, elevation, power, weapon list with ammo, fuel, Fire). A dotted aim guide shows only the first 15% of the predicted arc. Controls — desktop: ←/→ heading, ↑/↓ elevation, W/S or PgUp/PgDn power (Shift = fine), Q/E weapon, A/D + fuel to drive, Space fire, mouse drag orbit, wheel zoom, Tab scoreboard; touch: on-screen dials for heading/elevation, a power slider, a weapon drawer, a Fire button, drag to orbit, pinch to zoom. Aim changes are sent throttled to 10/s so others see turrets move. During `resolving`, input is locked and the camera follows the first shell, then cuts to the blast. Shop: grid of weapons and items with price, owned count, description, money left, Ready button and a countdown. End screen: ranking, Rematch for the host. The client applies the `state` that follows a shot only after `playShot` finishes.

- [ ] Step 1: Implement.
- [ ] Step 2: `npm test` and `npm run typecheck` pass; `npm run build` succeeds.
- [ ] Step 3: Play a full 3-round match in two browser windows plus one bot: every weapon fired at least once and visibly behaves as its table row says; craters appear in both windows at the same place; a tank falls when dug under; shop purchases show up as ammo next round; closing one window mid-turn does not stall the match; the end screen shows the winner.
- [ ] Step 4: Repeat a short match at a phone-sized viewport using only touch controls.
