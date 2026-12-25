# New weapons, items and upgrades: the plan

Ten shells, five pieces of gear or passive items, and two upgrades, built in three batches on the branch
`new-arsenal` (working copy `D:\scorched-arsenal`). Each batch is typechecked, tested and committed before the
next begins. A fourth pass reviews and play-tests the lot. Nothing here is merged or deployed by the batches.

## What every new shell needs

- Rules: `WeaponId` in `src/shared/types.ts`; the entry in `WEAPONS` (`src/shared/weapons.ts`); behaviour in
  `src/shared/sim.ts` (`step`, `explode`, `resolveShot`); `CRATE_SHELLS` in `src/shared/match.ts` if crates may drop it.
- Bots: the wish list and the no-damage exclusion in `src/shared/bot.ts`; `UNAIMED` in `src/shared/shooting.ts` for
  shells that do no damage.
- Client: `SHELL_COLOR` and `buildShell` in `src/client/scene/models.ts`; a blast recipe in
  `src/client/scene/effects/recipe.ts` where the default does not fit; the shelf in `src/client/ui/shelf.ts`; a
  picture `public/art/shell/<id>.webp`, made the way the existing eighteen were (find out how; match their look).
- Tests: `tests/shelf.test.ts`, `tests/art.test.ts` (counts pictures), `tests/blastRecipe.test.ts`, and new tests
  for each shell's own rule.
- Replays: raise `RULES_VERSION` in `src/shared/replay.ts` once per batch and update the known fingerprint in
  `tests/matchReplay.test.ts`.
- Text: names and descriptions come from `weapons.ts`; `src/client/lang/en.ts` is the only language.
- A change to how a shell flies must be made in all four places that fly one: `resolveShot` and `predictLanding`
  in `sim.ts`, `solve` in `bot.ts`, and the aim guide in `src/client/game.ts`. Batch A first gathers the per-shell
  flight rules into one small table that all four read, so later shells change one place.

New gear also needs `GearId` and `GEAR` and the items literal in `match.ts`, the `use` case there, `botGear` in
`bot.ts`, and the pick prompt in `src/client/game.ts` when it asks for a place. New upgrades appear in the shop
and are bought by bots without more work, unless noted.

Descriptions are dry one-liners, as the existing ones are. Prices are per pack.

## Batch A: plain shells

| Shell | Price / pack | Radius, damage, dig | Rule |
|---|---|---|---|
| Breaker | $1400 / 1 | 20, 65, 10 | A plain bomb. "A proper bomb. Half a Sunfall at half the price." |
| Piercer | $600 / 2 | 4, 30, 2 | Its damage skips the shield and goes to the hull. "Goes through a shield as if it were not there." |
| Dropshot | $600 / 3 | 7, 36, 4 | When it stops rising, its sideways speed becomes nothing and it falls straight down; wind and magnets still act. "Stops at the top of its arc and falls straight down." |
| Furrow | $450 / 2 | 5 per cut, 20, 9 | Five craters in a line along the way it was flying, as Napalm lays its line of fire. "Cuts a trench along the way the shell was flying." |

- Bots: the self-safety check (no big blast near oneself) scales with the shell's blast, not a fixed 25. They
  prefer Piercer when the target's shield is 20 or more. They use Furrow when every elevation misses by more than
  8 (ground in the way), and otherwise as an ordinary shell. Dropshot needs nothing once the landing is predicted.
- The aim guide marks the ground under a Dropshot's highest point.

## Batch B: shells that leave something behind, or move things

| Shell | Price / pack | Reach, damage | Rule |
|---|---|---|---|
| Shunt | $650 / 2 | 10, 12, dig 0 | Every tank in reach, the shooter included, slides away from the blast by up to 10 units, further the closer it was. One unit at a time, stopping at the map's edge, a building or another tank, as driving does. Then falls are charged and mines tripped as after any shot. "Little damage. Shoves every tank near it away from the blast." |
| Slow Fuse | $700 / 2 | 14, 60, dig 8 | No blast on landing: a charge lies there for all to see and goes off as the owner's next turn begins (or when that turn would have come, if the owner is dead). "Lies where it lands and goes off as your next turn begins. Everyone can see it." |
| Sapper Charge | $300 / 2 | 14, 0 | Sets off every mine in reach (credited to the shooter), puts out burning ground in reach, and removes smoke, magnets, bogs and Slow Fuse charges whose middle is in reach. "Sets off every mine it reaches and puts out every fire. Harmless otherwise." |
| Minelayer | $700 / 1 | 8 | Three mines of the shooter's on a ring 6 units out, a third of a turn apart, seen only by the shooter's side. They arm when the shooter's turn ends, so the shot itself trips nothing. "Sows three mines where it lands. They arm when your turn ends." |
| Mire | $400 / 2 | 12, 0 | A bog that lasts two rounds of the table: no tank drives while it stands in one. Teleport still works. Every body alike. "Leaves a bog. Nothing drives out of it for two rounds." |
| Patch Round | $500 / 2 | 8, 0 | Every tank in reach gains 30 hull, never above its full hull. No money and no score for it. "Mends 30 hull on every tank it reaches. Friend or not." |

- Bots: Shunt at a target that is scoring (on the hill, carrying the prize) or within 10 units of a drop of more
  than 8. Slow Fuse at a target that has not moved this round; and a bot standing inside a charge's ring drives
  out if it has fuel. Sapper Charge at its own feet when standing in fire without fuel, at a charge whose ring
  covers it, or at a magnet within 30. Minelayer on the hill or the loose prize in those modes, never in classic.
  Mire at the prize's carrier or a tank beside the hill. Patch Round in team matches only, at an ally under 50 hull
  when no enemy is under 30.
- The client: a ring on the ground for a charge, with something that shows it is about to go off; a slide for a
  shunted tank; a dark bog on the ground (the smoke field's ground ring, darkened); hull bars rise during the
  playback of a Patch Round.
- A decoy near a mine still sets it off, as now.

## Batch C: gear, passive items and upgrades

| Name | Kind | Price | Rule |
|---|---|---|---|
| Supply flare | gear, pack 1 | $450 | Pick a place within 40 units, as for a decoy; a crate lands there at once. Refused where crates are switched off or the most crates allowed are already out. "Calls a crate down near you. Anyone can shoot it open." |
| Smoke discharger | gear, pack 1 | $250 | Smoke on your own tank, lasting as the shell's does. Does not end the turn. "Smoke on your own position. Does not end your turn." |
| Shield cell | gear, pack 1 | $450 | The shield becomes 40 if it was less; never added to what is there, and the capacitor does not raise it. Does not end the turn. "Raises a fresh 40-point shield on your turn. Does not end it." |
| Insurance | passive, pack 1 | $300 | Pays $600 at the round's end if you were knocked out by someone else that round. Used up every round, paid or not. "Pays $600 if you are knocked out this round. Lapses either way." |
| Spotting round | gear, pack 2 | $200 | Fires the present aim as a harmless shell and gives the turn back. One a turn. The turn's clock is put back by the time the shot took. It counts for nothing: no shot statistics, no ranging. "One harmless shell to see where it lands. Does not end your turn." |
| Heat lining | upgrade, 3 levels | $300, $500, $800 | Fire does 5 less to you for each level, wherever fire hurts (the landing, the spread, and each turn's start). |
| Mine detector | upgrade, 2 levels | $350, $600 | Shows the other side's mines within 30 units of your tank for each level. Bots do not buy it. |

- Bots: Supply flare on a turn with no crate within 60. Smoke discharger under 50 hull and not in smoke. Shield
  cell with no shield and under 60 hull. Insurance when placed last, at skill 2 and above. Never the Spotting round.
- The upgrade that shows mines is not called "Sensor mast": that name belongs to a turret fitting already.

## Pass D: review and play

A fresh reader goes through the whole branch for bugs in the rules, anything the server does not check that it
should (places and amounts the client sends), and anything a bot cannot cope with. Then real matches on a test
server: every new shell fired, every item used, a round finished and replayed, with pictures.
