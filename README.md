# Shellfall

A 3D, turn-based artillery game for two to eight players (people or bots) in private rooms, played in the browser.

## Run it on your computer

```
npm install
npm run dev
```

Then open http://localhost:8787. Create a room and share the link shown in the lobby; anyone who can reach your machine on that address can join. Add bots from the lobby to play alone.

### Or in Docker

```
docker compose up --build
```

Same address, http://localhost:8787. Edits to `src` rebuild inside the container. After changing dependencies, run `docker compose up --build -V` so the container gets a fresh `node_modules`.

## Controls

| | Keyboard | Touch / mouse |
|---|---|---|
| Turn the turret | Left / Right arrows | Heading slider |
| Raise or lower the barrel | Up / Down arrows | Elevation slider |
| Power | W / S | Power slider |
| Change shell | Q / E | Tap a shell |
| Drive (needs fuel) | A / D | Back / Forward |
| Fire | Space | Fire |
| Look around | | Drag; scroll or pinch to zoom |

Hold Shift for fine adjustment.

## Other commands

- `npm test` runs the rule and server tests.
- `npm run typecheck` checks types for the client and the server.
- `npm run deploy` builds and publishes to your Cloudflare account (needs `npx wrangler login` first).

## How it is put together

- `src/shared` holds every game rule: terrain, ballistics, weapons, scoring, bots. It is deterministic and has no browser or server dependencies.
- `src/server` is a Cloudflare Worker. Each room is one Durable Object that runs the shared rules and tells every browser what happened.
- `src/client` is the Three.js front end. It never decides an outcome; it only draws what the server reports.

All models are built in code and all sounds are synthesised, so there are no asset files.
