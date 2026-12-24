# Shellfall roadmap

A plan for building every feature on the list agreed on 2026-12-24. It is ordered so that each phase
stands on the one before it and ends with a game that works and can be played.

This is the overall plan. Before a phase starts it gets its own detailed plan (exact files, test cases,
step order); writing all of those now would only guess at code that earlier phases will change.

## Progress

Last updated 2026-12-24. Nothing deployed. Phases 0 to 5 are committed and pushed on the branch
`roadmap-phases-1-5`. The second round of work is planned at the end of this file, under "Round two".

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

---

# Round two

Agreed on 2026-12-24: build everything on the second list. Before planning I checked the code, and four
things on that list already exist, so they are improvements here and not new builds:

| Proposed | What is already there | What this plan adds |
|---|---|---|
| Team matches | Two teams (Hawks, Wolves), shared round win, chosen in the lobby | A friendly-fire setting, team score on screen, team chat |
| Public room list | Open rooms listed on the home screen with a join button | Mode and rules shown per room, and quick match on top of it |
| Bot difficulty | Three skill levels for aiming | Bots that play each mode properly; the level shown and chosen when adding a bot |
| Reconnect | The connection reopens by itself | A visible "reconnecting" state, and a test that the turn survives |

Sizes: S is up to a day of work, M a few days, L a week or more. The rules of work are unchanged: a failing
test first, the whole suite after, a look in the browser, and the 120-match balance run after any rule change.

## Phase 6: Make the match itself better (M)

Nothing here needs a deploy. It comes first because every later feature is judged by how a match feels.

### 6.1 Balance (S)
- **Problem:** 35 turns a round, 93% of rounds end in the rising sea, Crawler wins 44 of 120.
- **Change:** Slug damage up about a third; Crawler hull 112 to 106. One change at a time, a balance run after each.
- **Where:** `src/shared/weapons.ts` (shell table, body table).
- **Done when:** under 60% of rounds reach the rising sea, about 20 to 25 turns a round, and no body wins more
  than 36 of 120. The before and after numbers go in this file.
- **Result, 2026-12-24: partly done.** Slug damage 26 to 34 and Crawler hull 112 to 106 are in.

  | Run of 120 bot matches | Turns a round | Rounds reaching the sea | Crawler wins |
  |---|---|---|---|
  | Before | 34.7 | 93% | 44 |
  | Slug 34, Crawler 106 | 34.2 | 90% | 38 |
  | The same with a wider Slug blast (tried, not kept) | 33.2 | 89% | 38 |

  The Crawler is closer to the others. Round length did not move: the Slug still averages 10 damage a shot
  because bots miss most shots, so length is set by bot aim, not by shell numbers. That moves to 6.2. Whether
  rounds are too long for people is not something this simulation can say.

### 6.2 Bots that play the mode (M)
- **Done 2026-12-24:** medium and hard bots hide in smoke when hurt and set a magnet beside themselves; smoke and
  magnets are never fired at anyone. Medium bots now try four barrel angles, not two: 16% of aims had no good
  answer because a hill was in the way, now 5%. Medium and hard aim is a little tighter, easy is unchanged.
  Over 480 simulated matches of medium bots: 34.2 turns a round before, 30.4 after; rounds reaching the rising
  sea 90% before, 83% after. Still long: tighter aim shortens rounds further but makes medium as sharp as hard was.
- **Change:** bots stand on the hill and return to it, carry the crate home and shoot the carrier, use magnets
  and smoke, and stop shooting team-mates. The skill level (easy, normal, hard) is shown in the lobby and chosen
  when adding a bot.
- **Where:** `src/shared/bot.ts`, `src/client/ui/lobby.ts`, `match.ts` (`addBot` takes a level).
- **Tests:** in a bot-only match of each mode, bots score mode points (hill seconds, captures) above a floor.

- **Hill and prize modes fixed 2026-12-24.** A tank had 24 fuel for the whole round and the goal was about 84 away,
  so nobody could get there. It now gets a fresh 24 every turn, up to what it began the round with. In 60
  simulated matches a mode: turns begun on the hill 2% before, 33% after; prize being carried 1% before, 24% after.

### 6.3 Teams, finished (S)
- **Change:** a friendly-fire setting (on, half, off) in custom rules; team totals in the score list; a team-only
  chat channel.
- **Where:** `match.ts` (damage step, `Rules`), `core.ts` (chat routing), `ui/hud.ts`, `ui/chat.ts`.
- **Tests:** a hit on a team-mate does full, half or no damage by setting; team chat reaches only the team.

### 6.4 Reconnect you can see (S)
- **Change:** a "reconnecting" banner while the connection is down; the turn clock and the player's turn survive
  a drop of up to the turn length.
- **Where:** `src/client/net.ts`, `store.ts`, `ui/hud.ts`; `core.ts` already marks players away.
- **Tests:** a room test that drops and restores a player mid-turn and finds the same turn and kit.

## Phase 7: Finding a game and learning it (M)

### 7.1 Quick match (S)
- **Change:** one button on the home screen. It joins the fullest open room that has started no match and has a
  free seat, or opens a new public room and waits. Rooms get a "listed" setting, on for quick-match rooms.
- **Where:** `src/server/directory.ts` (a `/pick` route), `index.ts` (`POST /api/quick`), `ui/home.ts`.
- **Tests:** picks the fullest room with space; never a tournament, daily or private room; opens one when none fit.
- **Limit:** the choice and the join are two steps, so a room can fill in between; the client then asks again.

### 7.2 Room list with detail (S)
- **Change:** each listed room shows its mode, round count and any custom rules, in both languages.
- **Where:** `Listing` in `core.ts`, `ui/home.ts`.

### 7.3 Tutorial (M)
- **Change:** a guided first match on a fixed small map against one still target: turn, raise, set power, fire,
  read the wind, buy one shell, move. Each step waits for the player to do it. Offered once on first visit and
  kept on the home screen as "How to play". Uses the target-range mode already built.
- **Where:** new `src/shared/tutorial.ts` (the steps and what completes each), new `src/client/ui/tutorial.ts`.
- **Tests:** each step completes on the right action and not on a wrong one; skipping is always possible.

### 7.4 Phone layout (M)
- **Change:** every screen at 360 to 430 pixels wide, portrait and landscape, in English and Hebrew: controls
  reachable by thumb, panels that scroll, text that fits.
- **Where:** `src/client/style.css`, small changes in `ui/*.ts`.
- **Checked by:** the browser window resized to phone sizes for every screen. Real touch still needs a phone.

### 7.5 Sound and music (M)
- **Change:** a sound for each thing added since the first round (crate pick-up, capture, emote, medal, lightning
  warning, building collapse, bracket advance), and two more music tracks chosen by map mood.
- **Where:** `src/client/audio.ts` (sounds are made in code, so nothing is downloaded).
- **Limit:** I cannot hear. I can check that each sound plays at the right moment and at a sane level; whether it
  sounds good needs your ears.

## Phase 8: Reasons to come back (M)

### 8.1 Seasons (S)
- **Change:** a monthly table next to the weekly one. At the month's end the top places get a season paint
  scheme, and ratings move a third of the way back to 1000.
- **Where:** `src/server/records.ts` (a `season` table and an alarm), `shared/ranking.ts`, `ui/tables.ts`, `looks.ts`.
- **Tests:** the month rolls over once, rewards go to the right ids, ratings regress.
- **Honest limit:** until accounts exist, a season reward belongs to a browser, not a person.

### 8.2 Weekly rule twist (S)
- **Change:** each week has one modifier (low gravity, wild wind, crates everywhere, no shop) drawn from the
  week number, offered as a "This week" button and with its own table.
- **Where:** `src/shared/daily.ts` grows a `weeklySetup(week)`; the server enforces it the way it enforces the daily.
- **Tests:** same week gives the same setup everywhere; the tamper tests of the daily repeated for the weekly.

### 8.3 Tank parts (M)
- **Done (2026-12-24):** a turret fitting (stowage rack, sensor mast) and a hull fitting (armour skirts, cage armour),
  shaped in `src/client/scene/parts.ts` to fit every body. Not carried into replays, which show bare tanks.
- **Change:** turret and tread styles as separate choices beside body and paint, three of each, earned by play.
  Looks only: no effect on the rules.
- **Where:** `src/client/game.ts` (models), `looks.ts`, `match.ts` (two more fields in setup, validated).
- **Tests:** a locked part is refused by the server-side check of the kind already used for paint.

### 8.4 Spectator predictions (S)
- **Change:** before each round, watchers pick who will win it; right picks earn points shown in a watcher list.
  Points are worth nothing and buy nothing. No money, real or play, is staked.
- **Where:** `match.ts` (a `pick` action for non-players, settled at round end), `ui/hud.ts`.
- **Tests:** only watchers may pick, once, before the first shot; points settle correctly.

## Phase 9: Replays and shared maps (M)

### 9.1 Kill cam (S)
- **Change:** when you are knocked out, the shot that did it plays back once from the shooter's side.
- **Where:** `src/client/game.ts`, using the recorded shot the replay system already keeps.

### 9.2 Full-match replays (M)
- **Change:** a whole match kept as its seed, setup and list of actions, and played back by running the rules
  again. A match is a few kilobytes this way. Speed control and jump to a round.
- **Where:** `src/shared/replay.ts`, `server/replays.ts`, `client/replayPage.ts`.
- **Tests:** a recorded match replays to exactly the same final state; a replay from an older rules version is
  refused with a clear message, not played wrongly.
- **Risk:** any rule change breaks old replays. Each replay carries a rules version and old ones expire.

### 9.3 Community maps page (M)
- **Change:** browse shared maps with a small picture, play count and thumbs-up; sort by new and by liked.
  A "report" button hides a map after several reports until looked at.
- **Where:** `server/replays.ts` (map index gains name, plays, likes, reports), new `ui/maps.ts`.
- **Tests:** one like per person per map; reports hide a map at the threshold; names are filtered.
- **Needs you:** map names are text from strangers shown to everyone, so someone has to look at reports once the
  game is public.

## Phase 10: Going live, then accounts (L, needs your word)

### 10.1 Before deploy (S)
- **Reported maps, done 2026-12-24:** the Maps tab of the admin panel (`/admin`) lists shared maps, reported ones first;
  an admin keeps one (its reports so far stop counting) or removes it for good. The panel replaced the earlier `/keeper`
  page and its `KEEPER_KEY`: it is opened with an admin account, the first being `admin` with the secret
  `ADMIN_PASSWORD` (see the README).
- One whole review of room admission and public uploads (four review rounds each found gaps in the last).
- A privacy notice and a terms page; the "erase my records" route already exists.
- Cloudflare's own rate limiting and bot protection in front of the public routes.
- Cost figures for the database and replay storage.

### 10.2 Deploy (S)
- Waits for you to say so. Then a first deploy, and the checks that only a live site allows: two real networks,
  a real phone, a real tournament.

### 10.3 Accounts and friends (L)
- Sign in by a link sent to an email address; progress moves from the browser to the account.
- Friends list, invite a friend to your room, see who is online.
- Needs an email sender set up, which is a service choice and may cost money: I will bring figures first.

## Order

```
Phase 6 match  ->  Phase 7 finding and learning  ->  Phase 8 coming back  ->  Phase 9 replays, maps  ->  Phase 10 live
6.1 balance        7.1 quick match                   8.1 seasons              9.1 kill cam               10.1 before deploy
6.2 bots           7.2 room detail                   8.2 weekly twist         9.2 full replays           10.2 deploy
6.3 teams          7.3 tutorial                      8.3 tank parts           9.3 community maps         10.3 accounts
6.4 reconnect      7.4 phone, 7.5 sound              8.4 predictions
```

- Balance comes before bots and the tutorial, because both are tuned against the numbers it sets.
- Full replays (9.2) come after every rule change in phases 6 and 8, so the recorded format is not broken twice.
- Phases 7.4, 7.5, 8.3 and 9.1 touch only the client and can go to helpers in parallel with rule work.
- Seasons and community maps work before accounts but are worth more after them.

## What I would cut

Spectator predictions and tank parts are the least needed. Community maps carry a standing moderation duty.
Everything in phases 6 and 7 is worth its cost.

