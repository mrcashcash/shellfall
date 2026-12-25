# Finishers and funny moments — design

Date: 2026-12-25. Branch: `finishers`.

## Intent

Make the moments after a shot funny to watch. The owner asked for things like a
silly air strike or a huge hand thumping a tank, set off by the player, "and
etc.". The game looks realistic; the comedy sits on top of that on purpose (a
serious tank flattened by a giant hand). The jokes are acted out inside the
game's own 3D world with the real tanks on the real ground, not as video files.

## Goals

- A player who knocks out an enemy tank with a shot can have a **finisher**
  play on the wreck, and every player in the room watches it.
- Three finishers to start: **The Hand**, **Overkill air strike**,
  **Anvil and piano**.
- The same finisher shows on the round-ending replay link and in a saved
  whole-match replay.
- **Shame moments** that play by themselves: hitting your own tank, and a shot
  that lands nowhere near anyone.
- A room switch, **Serious mode**, that turns all of this off.

## Non-goals (this design)

- Owning, earning or buying finishers. All three are free to everyone for now.
  (The server keeps no inventory of anything today; that is its own design.)
- Saving a moment as a video file. Own design, later.
- Crew reactions (white flags, smoke rings). Later, small.
- New languages. English only, as now.

## Anti-goals

- Any change to damage, money, score, terrain or who wins. A finisher is
  pictures and sound only. Its bombs dig no craters.
- A match that plays differently for two players, or a saved replay that no
  longer matches.
- Slowing the game down for kills that have no finisher.
- Copying a named gag, character or sound from an existing game, film or
  cartoon. A falling anvil and a falling piano are common property; the models
  and sounds are made for this game.

## Constraints found in the code

- The server works out the whole shot the instant Fire is pressed, pays the
  kill, and sets one clock for the next turn (`case 'fire'`,
  `src/shared/match.ts`; `duration = end + 1.5 (+2.5 if final)`). No client
  answers back, and there is no pause after a kill.
- The round-ending replay is stored at that same instant, before anything
  later could be chosen (`buildReplay`, `src/server/core.ts`).
- A saved whole-match replay re-runs the recorded actions through the rules
  (`src/shared/replay.ts`). An action not listed in `plain()` makes the match
  unkeepable.
- Emotes go round the ordered message queue and are recorded nowhere.
- Deaths also come from mines, Slow Fuses and fire (`burn` effects, no shot),
  and `death` events fire for decoys and range targets too.
- All sound is synthesized (`src/client/audio.ts`); there are no sound files.
- Only pure modules have tests; `game.ts`, `effects.ts` and `stage.ts` have
  none.

## Approaches

1. **Arm it before you fire (chosen).** The player keeps one finisher armed, a
   small control beside Fire, and it travels with the fire action. The server
   decides at fire time whether the shot earns it and puts the result in the
   shot it already sends. Everything downstream (live play, knock-out replay,
   both replay formats) gets it for free and identically. Cost: the choice is
   made before the kill, not after.
2. **A two-second choice after the kill.** Closest to the first sketch, but it
   needs a new pause in the server clock after every kill, a new action, a
   server-made choice for bots, a rewrite of the already-stored round replay,
   and care that the victim's queue does not skip it. It also slows every
   kill for everyone while one player decides.
3. **Send it like an emote.** Cheapest, but it would show mid-shot, would be
   missing from every replay, and can differ between players.

The owner handed the how to the builder; 1 was picked because it is the only
one that cannot desync and costs nothing when no finisher plays. The visible
difference from the first sketch (choose while aiming, not after the kill) is
to be pointed out to the owner at approval.

## What players see

### Arming

- Beside the Fire button, a small **finisher chip** shows the armed finisher's
  icon. Pressing it opens four choices: The Hand, Overkill air strike, Anvil
  and piano, None. The choice is remembered on this device and stays armed
  from shot to shot.
- First-time default: The Hand.
- In Serious mode the chip is not shown.
- On phone-size windows (844x390, 390x844) the chip must not push Fire out of
  reach or cover the shell shelf.

### When a finisher plays

A finisher plays when all of these hold:

- the shot came from a player's Fire (not a mine, Slow Fuse or fire);
- it killed at least one real tank that is neither the shooter nor on the
  shooter's side (not a decoy, not a range target);
- the shooter had a finisher armed, and the room is not in Serious mode.

If the shot kills several enemies, it plays on the last one to die. One
finisher per shot.

It starts about 0.4 s after the knock-out and lasts at most 3 s. The server
adds 3 s to that shot's clock so the next turn does not start under it. The
kill toast names it ("Ana flattened Ben", and so on, one line per finisher).

Bots get finishers too: the server picks for a bot from the three, in a way
that does not use the match's dice (so saved replays still match).

### The three finishers

- **The Hand.** A shadow spreads over the wreck; a huge hand drops out of the
  sky palm-down, slams it, and lifts away. The wreck stays squashed flat for
  the rest of the round. Dust ring, camera thump, a falling whistle, a thud
  and a small squeak.
- **Overkill air strike.** A slow propeller plane drones across and drops a
  ridiculous string of bombs, every one onto the tank that is already dead.
  The last thing to fall is a kitchen sink. Flashes and smoke only; the ground
  does not change.
- **Anvil and piano.** An anvil drops on the wreck with a clang. A beat of
  silence. Then a piano lands on the anvil with a wrong chord and its keys
  scatter.

Models are simple and code-built, in the game's realistic materials. Sounds
are synthesized like the rest.

### Replays

A finisher plays **once per viewer**, in the first showing of the shot, after
the knock-out (and after the finale slow motion on a round-ending shot). The
second showings that follow on the same screen stay exactly as they are today
and stop at the knock-out: the victim's knock-out replay and the instant
replay of a round-ending shot do not repeat the finisher. (Builder's call: in
a two-player game every kill ends the round, and the same gag twice in a row,
six seconds of it, is not funny. The server's 3 s covers one playing.)

- **Round-ending replay link**: its first showing includes the finisher.
- **Whole-match replay**: includes it, at 1x, 2x and 4x and when skipped.
- Skip always works and leaves the scene in its end state (a wreck squashed by
  The Hand stays squashed).

### Shame moments

Worked out by each client from the shot's own events, so they show the same in
every replay. Off in Serious mode. Spotting Rounds never count.

- **Own goal.** The shooter's own damaging shell hurts the shooter's own tank:
  a sad trombone and "Own goal" over the tank.
- **Miles off.** A damaging shell whose every blast is far from every other
  tank, or that leaves the map: a tumbleweed rolls past the shooter and a
  cricket chirps. Shells that are not meant to hit (the `UNAIMED` list) never
  count. The distance is the builder's to tune; start at three times the
  camera's existing "near" distance of 18.

At most one shame moment per shot; Own goal wins. None on a shot that also
earns a finisher.

### Serious mode

- A host switch in the lobby with the other switches: "Funny moments", on by
  default. Off means Serious mode.
- Stored as a top-level yes/no on the room settings where absent means on (the
  pattern `arm` uses), not inside `rules`, so it does not mark a public room
  as custom and does not touch the daily challenge's rule sets.
- Rooms with no host controls (open games, club games, cups) run with it on.

### Quiet settings

- With reduced motion: no finisher animation and no camera thump. The toast
  still names the finisher, and a wreck hit by The Hand is still shown flat.
- On low quality: fewer particles and bombs; same story beats.
- A finisher is only drawn where the viewer can see the wreck (fog and smoke
  hide it as they hide tanks).

## How it fits together

- **Fire action:** gains an optional finisher id. The server ignores an
  unknown id. `plain()` keeps the field so whole-match replays re-run it.
- **Deciding:** a pure function in `src/shared` takes the match, the shooter,
  the shot's events and the asked-for finisher and returns nothing or
  `{ kind, tank, t }`. The fire case calls it, adds 3 s to `duration` when it
  returns one, and puts it on the shot effect as an optional field.
- **Round replay:** `buildReplay` copies the field and rewrites its tank id
  like the ids it already rewrites. It also stores an optional yes/no for
  Serious mode, so a link from a Serious room plays no shame moment. Old stored replays have no field and play
  as before; the format number stays 1.
- **Whole-match replay:** if the scripted-match fingerprint test trips, bump
  `RULES_VERSION`. Replays saved before this change may be refused after a
  bump; that is how every earlier rules change was handled.
- **Client:** a pure module turns a finisher kind plus the quality switches
  into a timeline of steps (what appears, when, where, which sound). `game.ts`
  plays timelines with the existing frame loop, effects and camera; the kill
  cam and the instant replay are not changed. A wreck's squashed state lives
  on the unit and is cleared when the tank is rebuilt for a new round.
- **Shame moments:** a pure function from the shot effect and tank positions
  to nothing, `'own'` or `'miles'`.

## Testing

- Shared rules: when a finisher is and is not awarded (ally, self, decoy,
  range target, mine kill, several kills, Serious mode, unknown id, bot), the
  3 s on the clock, the replay id rewrite, `plain()` keeping the field, and a
  whole-match replay with a finisher re-running to the same fingerprint.
- Client pure modules: each timeline's length is 3 s or less, reduced-motion
  and low-quality variants, shame detection.
- By eye, in a real match: each finisher on flat ground and on a slope, from
  the shooter's and the victim's screens, a round-ending kill, the shared
  replay link, a whole-match replay at 4x, Serious mode, both phone sizes.
  Browser checks follow the machine's graphics-card rule: pages draw on the
  Intel chip, at most one picture-taking page on the NVIDIA card at 30 frames
  a second, with the watchdog running.

## Order of building

1. Shared rules and server: the finisher id on Fire, the decision, the clock,
   both replay formats, Serious mode. Fully tested, nothing visible yet.
2. Client: arming chip, timelines, The Hand end to end including replays.
3. Overkill air strike, then Anvil and piano.
4. Shame moments.

Each step leaves the game playable.

## Smaller calls (builder's)

- A kill by a mine that a Sapper Charge sets off counts only if the death
  names the shooter.
- Finishers are on in the one-player modes (tutorial, campaign, daily); None
  is always on the chip.
- A player who rejoins mid-round sees an ordinary wreck, not a squashed one:
  the squash is pictures only and is not in the server's state.

## Left to the builder

- The look of each model, exact timings inside the 3 s, sounds, toast wording.
- Where the chip sits and how its menu opens.
- How a bot's finisher is picked, as long as the match dice are untouched.
- The "miles off" distance.
