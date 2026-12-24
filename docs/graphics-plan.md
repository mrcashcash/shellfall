# Shellfall graphics plan

Written 2026-12-24 after reading the scene code (`src/client/scene/*`, 2,980 lines, and `src/client/game.ts`)
and looking at the game in the browser at midday, with a shot in the air and a blast on the ground.

The aim: a match that looks striking in a still picture and exciting in motion, on a laptop, without
downloading large files and without slowing weaker machines to a crawl.

## What is there now

The base is better than most browser games, so this is a plan to finish a good start, not to replace it.

| Area | Today |
|---|---|
| Light and sky | Physical sky, six moods (golden hour, midday, dusk, storm, night, fog), sun shadows at 4096, image-based light from the sky, filmic tone mapping |
| After-effects | Bloom and a colour grade. Nothing else |
| Ground | One mesh, six surfaces blended (grass, rock, dirt, sand, snow, char), three-sided mapping on cliffs, photographed textures at 1 to 2 kB each |
| Plants and rocks | Instanced pines, broadleaf trees and boulders, wind sway, stumps where trees burn |
| Water | The stock Three.js reflective water plane |
| Tanks | Four bodies built from code with many parts (wheels, tracks, hatches, lights, antennas), six paint schemes, a shield shader, a wreck state |
| Effects | Sprite fireballs, smoke puffs, sparks, dirt, a ground ring, a flash light, camera shake, rain |
| Buildings | Plain grey boxes with teeth |

## What looks weak, in the order it hurts

Judged from the screenshots, most damaging first.

1. **The world ends in a straight wall.** The map is a square slab; at its edge the ground drops as a flat
   brown-green cliff into the sea. It is in most camera angles and it breaks the picture more than anything else.
2. **Explosions are small and soft.** A Heavy Slug lands as a few brown puffs. No shock, no heat, no debris
   with weight, no mark left behind that reads as scorched earth. This is the moment the whole game is about.
3. **No grass, only a grass picture.** Up close the ground is a stringy photo stretched over hills. Nothing
   stands up from it, nothing moves.
4. **Rock is noisy and boulders are crude.** The rock surface is high-frequency grain that shimmers; boulders
   are a dozen flat faces with odd shading.
5. **Buildings are untextured boxes.** They look like placeholders next to the tanks.
6. **Flat contact with the ground.** Tanks, trees and rocks have no soft darkening where they meet the ground,
   so they float a little. There is no ambient occlusion pass.
7. **The shell is hard to follow.** A small dot with a thin dotted wake; no streak, no smoke ribbon, no glow
   that says which shell it is.
8. **Water is one flat blue.** No shallows, no foam at the shore, no change with depth.
9. **Tanks are small and quiet.** At match distance they are a few dozen pixels. No dust when they drive, no
   exhaust, no recoil rock, no idle life; hits leave no mark on them.
10. **Edges shimmer.** Anti-aliasing is off on the renderer; foliage and thin parts crawl when the camera moves.
11. **Midday is flat.** Golden hour and dusk look good; midday and fog have little depth: no light shafts, no
    distance haze layering, clouds cast no shadows.

## The plan

Six stages. Each ends with the game working and looking better than before, and each is checked with
before-and-after screenshots at the same camera, mood and seed, plus a frame-rate reading.

Sizes: S is up to a day, M a few days, L a week or more.

### Stage 1: The frame (M)

Fix what is wrong in every picture before adding anything new.

- **An island, not a slab.** Replace the straight map edge with a natural shore: the outer band of the terrain
  mesh slopes into the sea with beaches, rocks and uneven coves, and continues under water. The playable
  square does not change, so the rules are untouched; only what is drawn beyond it does.
  `terrainMesh.ts` (the shore rings already there are the hook).
- **Distant land.** Two or three low islands and sea stacks far off, drawn once and fogged, so the horizon is
  not empty.
- **Water worth looking at.** Colour by depth (pale over sand, deep teal further out), a foam line where the
  sea meets the land that moves with the swell, soft edges where water cuts geometry, and sun glitter.
  One custom water shader replaces the stock one. `stage.ts`.
- **Anti-aliasing.** Multi-sample target is already there for the main pass; add a cheap edge pass after the
  grade so foliage and thin parts stop crawling.
- **Contact shadows.** A screen-space ambient occlusion pass (off on the low setting) so everything sits on
  the ground.

Done when: no straight edge is visible from any allowed camera position, and the before-and-after pair shows
grounding under tanks and trees.

### Stage 2: The blast (L)

The centre of the game. Build one explosion system with weight and reuse it for every shell.

- **Layers, in time order:** a white core flash (one or two frames), a fast expanding fireball that rolls and
  darkens into smoke (animated flipbook shader instead of plain sprites), a ground shock ring that bends the
  picture behind it (screen-space distortion), a dirt crown thrown up and falling back under gravity, glowing
  embers that arc and bounce, then a tall smoke column that leans with the wind and lingers.
- **Marks that stay.** A scorch decal with a glowing rim that cools over a few seconds; craters get darker
  wet-looking soil on the inside and a raised lip. Trees near a blast lose leaves and lean away; grass in the
  ring is burnt.
- **Light that sells it.** The flash lights the ground, the tanks and the smoke from inside; bloom and exposure
  dip for a beat after a big one.
- **Each shell its own look.** Today most share one recipe with a tint. Give each a signature: Heavy Slug a
  low heavy thump with a wide dirt crown; Scatter five quick crackers; Lance a white-hot line and a narrow
  jet; Napalm a spreading sheet of fire that crawls; Quake no fireball, rolling ground rings and dust from
  the whole area; Mole a geyser of earth from below; Sunfall a column, a cap and a second ring.
- **Water hits.** A proper column of white water, a spreading ring, mist that drifts.
- **Sound stays in step.** Each layer has a moment the audio can hook; no new sound work is planned here.

`effects.ts` grows into a small folder (`effects/` with `blast.ts`, `smoke.ts`, `decals.ts`, `distort.ts`).
Budget: a Heavy Slug blast must cost under 2 ms of frame time on the reference laptop; the low setting drops
the distortion pass and halves particle counts.

### Stage 3: The ground and what grows on it (L)

- **Real grass.** Instanced blades in patches around the camera (not the whole map), bending in the wind,
  parting around tanks, flattened along track marks, burnt black inside scorch rings and gone inside craters.
  Density falls with distance and on the low setting.
- **Better surfaces.** Replace the grainy rock with a layered rock (strata lines on cliffs, moss on tops,
  lichen patches), add a normal and roughness channel for every surface, blend by height so sand fills the
  low cracks and grass sits on top. Wet look in rain: darker, shinier, puddles in flat hollows.
- **Rocks and cliffs.** Boulders rebuilt with more faces, proper normals and the same rock material as the
  cliffs, half sunk into the ground. Scree at the foot of steep slopes.
- **Small life.** Flowers and bushes in clumps, reeds at the shore, fallen logs. All instanced, all cheap.
- **Trees.** Keep the two kinds, add a third (a bare or dead tree for burnt and high ground), vary size and
  lean more, soften the very saturated green, add a blob of shadow under each on the low setting.

Textures: generated in code where possible. If photographed ones are needed, they can be made on this
computer with the local image tool; any download needs your yes first.

### Stage 4: The tanks (L)

They are the players. They should be the best-looking things on screen.

- **Presence.** A subtle coloured rim light and ground glow in the player's colour so each tank reads at a
  distance; the active tank gets a soft pulse instead of only a label change.
- **Life.** Idle engine shake, exhaust haze, antenna sway, headlights that come on at dusk and night, the
  turret and barrel easing to the aim instead of snapping, suspension that follows the ground.
- **Firing.** Barrel recoil and return, the hull rocking back on its suspension, a muzzle flash with a
  directional blast of smoke and dust kicked off the ground in front, a spent-casing puff.
- **Driving.** Dust plumes from tracks and wheels (spray in rain, wake in shallows), deeper track marks that
  fill slowly, the hover body rippling grass and water beneath it, the walker placing each foot.
- **Damage you can read.** Three wear stages by hull: scorch and dents, then smoke and a flickering fire,
  then sparks and a limp. A hit knocks the tank and throws sparks from the point of impact. The shield flares
  as a hex ripple from where it was struck.
- **Death.** The turret blown off and tumbling, a secondary cook-off, a burning wreck that smoulders for the
  rest of the round.
- **Paint.** The six schemes get proper materials (the chrome really mirrors the sky; camo is matte), plus
  wear on edges and mud on the lower hull that builds through a round.
- **Buildings**, since they share the toolkit: stone blocks with mortar lines, a door, arrow slits with depth,
  moss at the base, banners in the wind; they crack before they fall and collapse into rubble that stays.

`models.ts`, `vehicles.ts`, `build.ts`. Tank parts from the features plan (turret and tread styles) fit here
and would be built at the same time.

### Stage 5: Air, light and weather (M)

- **Light shafts** through trees and clouds at golden hour, dusk and storm.
- **Cloud shadows** drifting across the ground at midday, which fixes the flat look more than anything else.
- **Layered distance haze** so far hills fade in bands, and height fog that pools in valleys in the fog mood.
- **Rain that lands:** splashes on the ground and water, drops running off the camera now and then, wet
  surfaces, darker sky flashes with lightning that actually lights the scene and throws shadows.
- **Night worth playing:** moonlight with a cool rim, stars and a moving cloud layer, tank lights, tracer-bright
  shells, blasts that light the whole valley.
- **Wind you can see:** drifting seeds and leaves, smoke and banners leaning with the wind arrow, so the most
  important number in the game is visible in the world.
- **Two new moods** if time allows: snow (falling flakes, white-capped ground using the snow surface that
  already exists) and a red dawn.

### Stage 6: The camera and the show (M)

Good pictures need good framing.

- **Shot camera.** A choice per shot of following the shell, a side-on tracking view, or a view from the
  target looking back; slow motion for the last half second of a shot that will hit.
- **Shell in flight.** A smoke ribbon, a heat streak, a glow in the shell's colour, a whistle of speed lines
  at the end; each shell model easier to tell apart.
- **Depth of field** on the home screen, the kill cam, the round replay and the results, not during aiming.
- **Round openers and closers.** A short sweep over the map at the start of a round; a hero shot of the winner
  at the end with the wrecks smoking behind.
- **Motion polish.** Camera shake by distance (already there) plus a slight zoom punch on big hits and a
  breath of film grain and vignette that can be turned off.
- **The aiming picture.** A cleaner arc guide, a ghost of the last shot's path so the player can correct by
  eye, a landing marker that respects fog and smoke.

## Keeping it fast

- **Three settings** instead of the two there are now: low (phones), normal, high. Chosen automatically from
  a two-second frame-rate reading at start, changeable in the Keys panel.
- **A frame budget** written down per stage and measured in the browser; a stage is not done if normal
  drops under 50 frames a second on this laptop in a four-tank match with a blast on screen.
- **Download size** stays small: effects and most textures are made in code. The code bundle may grow by
  roughly 60 to 100 kB over the six stages.
- **Reduced motion** is respected everywhere: no shake, no slow motion, no distortion.

## How it will be checked

- A fixed set of twelve reference shots (camera, mood, seed) captured before stage 1 and after every stage.
- Frame time read from the page with a blast on screen, at each setting.
- Every mood looked at after any change to light, since they share one table.
- What I cannot judge: whether it looks good to you. Each stage ends with the pictures for you to look at.

## Order and reasons

```
1 The frame  ->  2 The blast  ->  3 Ground  ->  4 Tanks  ->  5 Air and weather  ->  6 Camera
```

- Stage 1 first because the map edge spoils every picture taken afterwards.
- Stage 2 second because it is the game's main event and the biggest gap.
- Stage 3 before 4 because grass, dust and scorch marks are what tank effects interact with.
- Stages 5 and 6 are independent of each other and of 4; they can run in parallel with helpers.

## What I would cut if time runs short

New moods, the round opener sweep, mud build-up on hulls and small plants. The edge, the blast, grass and
tank firing and damage are the parts that change how the game looks to a newcomer.

## Where it stands (2026-12-24)

All six stages are built. Four tanks with a Heavy Slug blast hold the display's cap of about 57 frames a second on the
normal setting. The style leans realistic at the owner's request: greyed service paint, a ground glow only on the tank
whose turn it is, and less sun glare.

Added on 2026-12-24, after the six stages:
- The blast's pressure wave bends the picture and the picture darkens for a moment after the flash.
- The picture streaks toward a shell in its last moment; rain leaves drops on the lens.
- A switch for the film look (grain and dark corners) in the Keys panel.
- Two more skies for clear rounds: light snow (flakes, patches of snow on the ground) and a red dawn.
- Wheels turn as a tank drives, engines breathe exhaust, grass stays down where tracks ran, trees near a blast shed leaves.
- Paint and fittings show in shared replays, and replays keep the new skies.
- The canyon map ends on a rounded, wandering line (rules version 3).
- The low setting's sea has shallows and a foam line.

Also added: track links run with the wheels, and the player's own tank shows as a faint outline when a hill stands in front of it.
Checked in the browser: the film look switch, lightning in a storm round, the map editor's brush.

Added on 2026-12-25:
- A fourth setting, "Sharpest", chosen by hand in the Keys panel: the picture is drawn at one and a half times the screen and brought down, the sea's mirror is twice as fine. It held 60 frames a second on the RTX 3060.
- Every setting but the lightest gets a light sharpening after the edges are smoothed.
- Snow lies in drifts, ends on a soft wandering line instead of white specks, and glints in the sun.
- Tank paint carries rain streaks down its sides and dust on its decks, and takes the light less evenly.

Still open:
- Not seen by eye: the outline behind a hill (the camera kept the tank in view), pressed grass, falling leaves, wheels and tracks in motion.
- Not checked: reduced motion, phones and narrow windows (the browser would not shrink), a replay page, the automatic step down to low.
