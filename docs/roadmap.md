# Shellfall roadmap

A plan for building every feature on the list agreed on 2026-12-24. It is ordered so that each phase
stands on the one before it and ends with a game that works and can be played.

This is the overall plan. Before a phase starts it gets its own detailed plan (exact files, test cases,
step order); writing all of those now would only guess at code that earlier phases will change.

## Progress

Last updated 2026-12-24. Nothing deployed, nothing committed. The test count is in the latest report.

| Item | State | Seen in the browser |
|---|---|---|
| 0. Bug review (six defects) | Done | No: three have tests, three are by reading |
| 1.1 Custom rules | Done | Yes: lobby, calm wind, banned shell gone |
| 1.2 Tank upgrades | Done | Yes: shop, armour gave 124 hull next round |
| 1.3 New shells | Done | Smoke and magnet yes; napalm and mole fired without error but not watched |
| 1.4 Weather | Done | Fog and storm rain yes; lightning warning ring not caught on screen |
| 1.5 Buildings | Towers and walls done; bridges not built | Yes: towers standing on the map |
| 0. Local server, download size, sound tuning | Not started | |
| 2.1 Modes | Done: king of the hill, capture the crate, bare knuckle, target range | Hill, range and the crate's home ring yes; a capture and bare knuckle by tests only |
| 2.2 Campaign | Done: ten levels, stars, progress kept in the browser | Yes: list, locks, level 1 played, results, try again |
| 2.3 Spectator view | Done: watchers get a clean view and can click a name to look at a tank | Yes, from a second browser identity |
| 3. Touch aiming | Built by a helper: drag from your tank to aim, second finger for elevation | No: needs a real touch screen |
| 3. Emotes | Built by a helper: six, shown as a bubble over the tank | Yes |
| 0. Download size | Three.js split into its own file (658 kB) from the game code (158 kB) | Yes, both files load |
| 3. Replays | Built by a helper: a round's last shot is kept under a code; `/replay/CODE` plays it | Yes: link copied in the shop, page played the shot |
| 3. Looks | Built by a helper: six paint schemes earned by matches, wins and campaign stars | Yes: lobby row with locks, Stripes on a tank |
| 3. Languages | Built by a helper: English and Hebrew (about 590 texts each), right to left, picked from the browser, changeable on the home screen | Yes in Hebrew: home, leaderboards, tournament, lobby, in-match screen. Shop, results and phone sizes not looked at |
| 3. Deploy | Waiting for your word: "dont deploy" still stands | |
| 4. Medals | 14, judged at the end of a match, kept in the browser | Home list yes; winning one not seen |
| 4. Daily challenge | One fixed match a day, the same for everyone; best score kept | Yes: started from the home screen |
| 4. Record books | Server keeps every finished match, a rating per player, a weekly table and each day's challenge table; a player can erase their own entries | Leaderboards page yes (empty); filled tables read back from a scripted match, not seen on the page |
| 4. Sign-in, friends | Not built: needs a deployed site and a way to send email | |
| 5.1 Map editor | Brushes (raise, lower, smooth, flatten), twelve saved maps on the device, play on your map | Yes: painted, saved, played on it |
| 5.2 Tournaments | Knock-out for 2 to 16: sign-up, draw with byes, a room per duel that starts itself, no-shows forfeit after four minutes | Yes: started one, five signed up, draw with byes shown, entered my duel's room and came back. A scripted duel moved its winner on. A whole tournament to a champion not played |
| 5.3 Voice | Not built, as recommended: emotes first | |

Calls I made along the way, as asked:

- **Loader upgrade** makes shell packs 10% cheaper per level, in place of one extra shell per pack, which made cheap packs far too strong.
- **Mole** was cut back after the balance run (reach 40 to 20, damage 38 to 30, price $750 to $900): it averaged 34.5 damage a shot, now 25, level with the Heavy Slug.
- **Smoke** hides name tags and hull bars and spoils bot aim. It cannot truly hide a tank from a human, because every player's screen is sent the positions.
- **Magnets** bend the aim guide for humans; bots do not allow for them.
- **Bridges** are left out: a deck tanks can stand on changes how ground height works everywhere, which is too much risk for what it adds. Say if you want them.
- **Modes are a setting, not a framework.** The roadmap planned a mode interface first; three modes fit as plain branches, so I left the framework until a mode needs it.
- **Bare knuckle keeps its rounds.** The roadmap said one life for the whole match; that made matches a couple of minutes long, so each round is a fresh start with the same kit and no shop.
- **King of the hill pays per turn** (60 points and $60 for starting a turn on the hill) and does not end the round early.
- **Campaign stars**: one for finishing first, one for a 200-point lead, one for landing 4 shots in 10. The roadmap's "unhurt" and "speed" stars need figures the match does not record yet.
- **Public list still shows lobbies only.** Watching works by room code or invite link.
- **Buildings are on by default**, with a host switch to turn them off. Bots now see a building in the way of a shot and pick another arc.
- **Capture the crate** pays 250 points and $250 for carrying the gold crate back to where you started; a hit makes you drop it.
- **Players are known by their browser, not an account.** The server already knows each browser by a hash of a secret it holds. Ratings, history and tournament entries hang on that, so they work today without sign-in. Clearing the browser loses them; sign-in later can adopt the same record.
- **Record books live in a Durable Object with its own SQLite**, not in D1: nothing extra to create when the site is deployed.
- **Ranked means people only.** A match counts toward ratings when it has two or more people, no bots, and is not the range, a campaign level or the daily challenge.
- **Daily challenge accepts today or yesterday (UTC)**, so a match begun before midnight still counts, and no other day can be picked.
- **Custom maps are kept on the device** (twelve at most) and sent to the room when you play. A map can also be shared by an eight-character code and opened in anyone's editor (server part tried by script; the two editor buttons not clicked).
- **Replays exist only for rounds that a shot ended.** A round ended by the rising sea or a fire has none.
- **Tournament duels are three rounds, classic rules, and cannot be reconfigured.** A tie on score goes to the player with more kills.
- **Medals are judged in the browser**, so they can be faked by someone who edits their own storage. They unlock nothing; ratings and tables are judged by the server.

## How the work is done

- Rules live in `src/shared` and are written test-first, as now. Every rule change comes with tests in `tests/`.
- Every phase ends with: typecheck clean, all tests passing, the bot-only whole-match test passing on every
  map and mode, a balance run of 120 bot matches, and a play-through in the browser.
- Nothing is deployed until you say so. Phases 1 to 3 run entirely on your machine. Phase 4 cannot be
  finished without a deployed database and a way to sign in.
- Sizes: S = a session, M = two or three sessions, L = a week of sessions or more.

## Decisions I need from you

These do not block phases 1 to 3. They block phase 4 and voice.

| Decision | Options | My recommendation |
|---|---|---|
| How people sign in | Email link; Google sign-in; name and password | Email link: no passwords to store, works for everyone |
| Voice chat | Build it; skip it and rely on emotes | Emotes first. Voice needs a relay service that costs money per minute and brings moderation duties |
| Languages | English only; English and Hebrew; more | English and Hebrew, built so more can be added as text files |
| Source control | Keep as plain files; start a git repository | Start one before phase 1, so each phase can be undone |
| Going live | Stay local; deploy to Cloudflare | Deploy at the end of phase 3, before accounts |

## Phase 0: Ground work (S)

| Item | What is done |
|---|---|
| Bug review | Fix what the background code review reports, each with a test that fails first |
| Local server | It sometimes misses a rebuild and serves a blank page. Find the cause or add a build-and-restart command |
| Download size | The script is about 800 kB. Split the 3D library from the game code so the first screen appears sooner |
| Sound tuning | One sitting with you listening: I change levels as you tell me what is wrong |

## Phase 1: Deeper matches (L)

No accounts needed. All of it is server rules plus pictures.

### 1.1 Custom rules (S)
- **Rules:** `Config` gains gravity (low, normal, high), wind strength (none, normal, wild), crate frequency,
  sudden-death timing (off, early, normal, late) and a list of banned shells. `sim.ts` reads gravity and wind
  from the world instead of constants. The shop hides banned shells and bots do not buy them.
- **Screen:** an "Advanced rules" fold in the lobby; guests see a one-line summary.
- **Tests:** each option changes the outcome it should; out-of-range values are refused.

### 1.2 Tank upgrades (M)
- **Rules:** four upgrades kept for the whole match, each with three levels: armour (more hull), barrel
  (higher top power), tracks (cheaper driving, steeper slopes), loader (one extra shell per pack bought).
  Stored on the player; applied when a round starts.
- **Screen:** an "Upgrades" row in the shop showing the current level and the next price. Tank models show
  armour plates and a longer barrel.
- **Balance:** rerun the 120-match simulation; bots buy upgrades by a simple rule.

### 1.3 More shells (M)
| Shell | Behaviour | Main risk |
|---|---|---|
| Mole | Digs in on landing, travels underground toward the nearest tank, comes up under it | Path through terrain must be deterministic |
| Smoke | No damage; a cloud that hides tanks and name tags inside it for two turns | Hidden-state rule: bots must not see through it either |
| Magnet | Planted on the ground; bends the path of shells passing near it for three turns | Aim guide and bot aim must account for it |
| Napalm strip | A line of fire along the shell's direction of travel | Reuses the fire rules; needs a cap on burning ground |

Each needs a model, a sound, a shop entry and bot handling.

### 1.4 Weather that matters (M)
- **Rain:** puts fires out one turn sooner and makes steep slopes impossible to drive.
- **Lightning:** in a storm round, once every few turns a bolt hits the highest ground on the map; a warning
  marker shows one turn ahead.
- **Fog:** a new round mood. Enemy name tags and the aim guide fade beyond a set distance.
- The weather becomes part of the match state (today it is only a look chosen on each player's screen), so
  everyone has the same weather.

### 1.5 Buildings and bridges (L)
- **Rules:** a list of structures in the world, each a box with hull points. Shells hit them; blasts damage
  them; at zero they collapse. A bridge is a walkable deck over low ground that drops what stands on it.
- **Maps:** each map type places a few towers, walls and bridges from the round's seed.
- **Pictures:** models built in code like the tanks, with a collapse into rubble.
- **Risk:** this is the largest change to the shot rules. Do it last in the phase, behind a host option.

## Phase 2: More ways to play (L)

### 2.1 Mode framework (M)
Today "last side standing wins the round" is written into `match.ts`. Pull it out into a small mode
interface: what ends a round, what scores, what the shop does, what the screen shows. Deathmatch and teams
become the first two modes. Everything below plugs into this.

| Mode | Rule | Size |
|---|---|---|
| King of the hill | A marked circle; a tank inside it at the start of its turn scores. First to a target wins | M |
| Capture the crate | One crate at a time; carrying it to your base scores; being hit drops it | M |
| Last tank standing | No shop, fixed loadout, one life for the whole match | S |
| Target range | One player, moving targets, a clock, a score | M |

### 2.2 Campaign against bots (M)
Ten set matches, each a saved preset (map, seed, rules, bots, a twist such as "night, two sharp bots, no
wind"). Stars for finishing, for finishing unhurt, and for speed. Progress is kept in the browser until
accounts exist, then moved to the account.

### 2.3 Spectator mode (M)
Join a room as a watcher: no seat, no turn, a free camera, and buttons to follow each tank. The server
already sends the same view to everyone; this adds a watcher role and its own controls.

## Phase 3: Phone, polish, and going live (L)

| Item | What is built | Size |
|---|---|---|
| Touch aiming | Drag from your tank to set heading and power, a second finger to raise the barrel; sliders stay as a fallback. Tested on a real phone | M |
| Emotes | Six reactions shown as a bubble over your tank for a few seconds, limited to one every few seconds | S |
| Shareable replays | The final shot of a round saved on the server (ground, tanks, events) under a short code; a link opens a page that plays it | M |
| Languages | All screen text moved to one file per language; Hebrew added with right-to-left layout; language picked from the browser, changeable in settings | M |
| Unlockable looks, first step | Paint schemes, shell trails and wreck styles as pure looks, earned by counters kept in the browser | M |
| Deploy | First public release on Cloudflare, with your go-ahead | S |

## Phase 4: Accounts and what they unlock (L)

Needs the sign-in decision and a deployed database (Cloudflare D1).

| Item | What is built | Depends on |
|---|---|---|
| Accounts | Sign-in, a profile (name, look), guest play still allowed. The browser token used today is linked to the account on first sign-in | Sign-in decision |
| Match history | Each finished match written to the database by the room | Accounts |
| Leaderboard | Ranked wins with a rating; weekly and all-time tables; rooms marked "ranked" must be humans only | Match history |
| Achievements | About thirty, checked on the server from match events (for example a kill on a Skipper's second bounce) | Match history |
| Unlocks on the account | Looks earned in phase 3 move to the account and follow you between devices | Accounts |
| Daily challenge | One seed a day: fixed map, wind and bots; your best score goes on that day's table | Accounts |
| Friends and invites | People you have played with, a friends list, "invite to my room" as a notice in the game | Accounts |

Things that come with accounts and cannot be skipped: a privacy notice, a way to delete an account, name
moderation, and protection against cheating on ranked results (the server already decides every shot, which
covers most of it).

## Phase 5: Making and competing (L)

### 5.1 Map editor (L)
Paint height with raise, lower, smooth and flatten brushes; place water level, spawn points, structures and
crates; play-test from the editor. Saved to the account and shared by a short code. The match takes a saved
map in place of a generated one.

### 5.2 Tournaments (M)
A bracket for eight or sixteen players. A tournament object on the server creates the rooms for each round,
collects results and advances winners. A bracket page shows progress. No-shows forfeit after a wait.

### 5.3 Voice (L, only if you choose to build it)
Direct connections between up to eight players, with the room passing the setup messages. Needs a paid relay
for players behind strict networks, a mute button per player, and push-to-talk as the default.

## Order and what depends on what

```
Phase 0  ->  Phase 1  ->  Phase 2  ->  Phase 3 (deploy)  ->  Phase 4  ->  Phase 5
             1.1 rules     2.1 modes     touch, emotes       accounts      map editor
             1.2 upgrades  2.2 campaign  replays, languages  leaderboard   tournaments
             1.3 shells    2.3 spectate  looks               achievements  voice (optional)
             1.4 weather                                     daily, friends
             1.5 buildings
```

- Modes (2.1) should come after custom rules (1.1), because both change the same part of `match.ts`.
- Campaign (2.2) uses custom rules, modes and the new shells as its twists.
- Daily challenge and leaderboard need accounts; the map editor needs accounts to save and share.
- Languages should land before phase 4, so new screens are written translatable from the start.

## Risks

| Risk | What I will do about it |
|---|---|
| Saved rooms from an older version break when rules change | Version the saved match; rooms from an older version are closed cleanly on load |
| Each new rule makes bots worse or matches lopsided | The 120-match balance run after every rule change; numbers recorded in this file |
| Buildings and the Mole shell make shot resolution slow | Measure the slowest shot in tests and set a ceiling |
| Costs after going live | Rooms, the room list and static files fit Cloudflare's low tiers; the database, replay storage and any voice relay are the parts that can grow. I will give figures before each is switched on |
| Features I cannot check alone | Sound, real phones and several real players need you or testers; each phase lists what was not seen |

## What I would cut if time runs short

Voice, tournaments and the map editor are the most work for the fewest players. Buildings are the riskiest
change to the core rules. Everything else is worth its cost.
