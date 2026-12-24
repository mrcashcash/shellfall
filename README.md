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

## Accounts and the admin panel

Anyone can play as a guest, exactly as before: a guest's progress stays in their browser and their money lasts one match. A player with an account logs in from the first screen and keeps their money (a bank that comes with them into ordinary rooms) and their progress on any device.

Accounts are made by an admin only; there is no sign-up. The admin panel is at `/admin`:

- **Accounts**: create, reset a password, switch off, delete, change role, set the bank, log out everywhere, look at or wipe saved progress.
- **Players**: everyone in the record books, guests included: set a rating, rename, erase records, ban.
- **Rooms**, **Matches**, **Maps**: rooms in use (and closing one), recent results, shared and reported maps.
- **Settings**: a notice for the first screen, guests on or off, new rooms on or off.
- **Log**: what each admin did, and when.

The first admin is the built-in `admin` account. Its password is the secret `ADMIN_PASSWORD` (at least 24 characters), which always opens that account; the secret is never stored, so changing it takes effect at once:

- on your computer, put `ADMIN_PASSWORD=...` in a file called `.dev.vars` (it is not committed);
- on Cloudflare, run `npx wrangler secret put ADMIN_PASSWORD`.

Without the secret nobody can get in until it is set.

## Other commands

- `npm test` runs the rule and server tests.
- `npm run typecheck` checks types for the client and the server.
- `npm run deploy` builds and publishes to your Cloudflare account (needs `npx wrangler login` first).

## How it is put together

- `src/shared` holds every game rule: terrain, ballistics, weapons, scoring, bots. It is deterministic and has no browser or server dependencies.
- `src/server` is a Cloudflare Worker. Each room is one Durable Object that runs the shared rules and tells every browser what happened. Accounts, sessions and bans live in one more (`accounts.ts`, with every rule in `accountBook.ts`).
- `src/client` is the Three.js front end. It never decides an outcome; it only draws what the server reports.

All models are built in code and all sounds are synthesised, so there are no asset files.
