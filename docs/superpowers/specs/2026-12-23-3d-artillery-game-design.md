# 3D online artillery game — design

Date: 2026-12-23. Working title: **Shellfall** (builder's call; rename freely).

## Intent

A modern, browser-based, online artillery game in the genre of the classic
turn-based tank games, played in 3D. For playing with friends through a
shared link. It is an original game: own name, art, weapons and look. It must
not recreate any existing game's names, art, levels or appearance.

## Goals

- 2–8 players per private room, each a human or a bot. No accounts.
- Create a room, share a link or code, play in the browser on desktop or phone.
- Full 3D: terrain, tanks, projectiles, explosions, free-look camera.
- All 3D models are made for this game (see "Models").
- Server decides every outcome so all players see the same result.

## Non-goals (for now)

- Public matchmaking, accounts, rankings, moderation.
- Persistent progression between matches.
- Caves or overhangs in terrain.

## Anti-goals

- Looking or reading like a copy of an existing game.
- A match that desyncs between players.

## Approaches considered

1. **Cloudflare Worker + one Durable Object per room, server-run simulation
   (chosen).** The room object holds match state and runs the shared
   simulation; browsers send inputs over WebSocket and replay the event
   timeline the server returns. One deploy, public URL, no servers to manage.
   The user approved this in conversation.
2. **Peer-to-peer (WebRTC), host browser is the authority.** No hosting cost,
   but the host can cheat, a host drop kills the match, and connections fail
   on some networks.
3. **Node server on a VPS.** Works, but needs a machine to run and maintain.

## How a match plays

- Lobby: host sets rounds (5–10), turn time, map size, bot seats and bot
  skill; players pick a name and colour; host starts.
- Round: tanks are placed on freshly generated terrain. Players act in turn
  order. Wind (direction and strength, 3D) changes every round.
- Turn: aim with **heading** (turn the turret left/right), **elevation** and
  **power**; pick a weapon; optionally spend fuel to drive; fire. A turn timer
  auto-skips. One shot per turn.
- Terrain is a heightmap: explosions dig craters, dirt weapons raise ground.
  Tanks drop when the ground under them goes, taking fall damage unless they
  have a parachute.
- Round ends when one tank (or none) is left. Damage and kills earn money;
  survivors get a bonus. Between rounds, a shop. After the last round, the
  highest score wins.

## Arsenal (original names; builder may tune numbers)

Weapons: Slug (free, unlimited), Heavy Slug, Scatter Pack (splits mid-air),
Burrower (digs deep, small blast), Mudslinger (raises a mound), Skipper
(bounces), Ember Pot (burning pool that flows downhill), Roller (rolls along
ground to the lowest point), Airburst (rains shrapnel from above), Lance
(straight fast shot, ignores wind), Quake (wide shallow terrain collapse),
Sunfall (huge blast, expensive).

Items: Shield (absorbs damage), Parachute, Fuel, Repair Kit.

## Look and feel

Clean stylised low-poly with neon accents: flat-shaded terrain coloured by
height, glowing tracer trails, particle explosions, screen shake, a simple
sky. Synthesised sound effects (no audio files). Camera: orbit around your
tank while aiming, follow-cam on the shot, free look otherwise. Touch
controls on phones.

## Models

Builder's call: models are built in code from geometry (tank hulls, turrets,
barrels, treads, shells, shield domes, parachutes, debris), with three or
four tank body variants and per-player colour. No downloaded assets, so
nothing to license.

## Technical shape (builder's calls)

- Client: Vite + TypeScript + Three.js.
- Server: Cloudflare Worker serving the static client and routing
  `/room/:code` WebSockets to a Durable Object per room (hibernatable
  WebSockets, state persisted in the object's storage).
- Shared simulation module (terrain generation, ballistics, explosions,
  damage, economy, bot aiming) that is deterministic and seeded. The server
  runs it and sends an event timeline plus the resulting state; clients only
  animate that timeline.
- Reconnect by a token kept in the browser; a disconnected player's turns are
  skipped or taken by a bot until they return. In-room chat.
- Runs locally with `wrangler dev`. Deploying to the user's Cloudflare
  account is confirmed with them first.

## Left to the builder

Exact numbers (damage, prices, physics constants), UI layout, bot
difficulty curves, map generation details, test strategy for the shared
simulation.
