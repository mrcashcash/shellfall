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

The Keys panel (H, or the question mark in a match) also holds the settings: any key can be changed under "Change keys", a gamepad works as soon as it is plugged in (stick or d-pad aims, triggers set power, A fires, bumpers change shell), phones and gamepads buzz on firing and on hits unless Vibration is off, and "Colour-blind friendly colours" swaps the team and tank colours for a set that stays apart and adds a shape beside each team.

When a match ends, everyone can press "Count me in" and vote for the next map. The next match starts when everyone has, on the map with the most votes; the host can also start it at any time.

## Accounts and the admin panel

Anyone can play as a guest, exactly as before: a guest's progress stays in their browser and their money lasts one match. A player with an account logs in from the first screen and keeps their money (a bank that comes with them into ordinary rooms) and their progress on any device.

Accounts are made by an admin only; there is no sign-up. The admin panel is at `/admin`:

- **Overview**: counts for right now, and the last 30 days as charts (matches, people who played, logins, new accounts).
- **Accounts**: create one or many at once, reset a password, switch off, delete, change role, set the bank and read its history, log out everywhere, look at or wipe saved progress. A password an admin hands out is only a first one: its owner is asked to choose their own.
- **Players**: everyone in the record books, guests included: level and experience, rating, rename, erase records, ban (for a time or until lifted) and mute (may play, may not chat).
- **Rooms**: rooms in use: watch one, see who is in it, remove a player, send it a message, close it.
- **Reports**: what players report from the chat box in a room, with the room's recent chat: ban, mute or dismiss.
- **Matches**, **Maps**: recent results, shared and reported maps.
- **Balance** lets admins set shell pack prices and sizes, damage, radii, crater depth, special effect strength, gear prices and effects, upgrade prices and bonuses, each tank’s starting hull, fuel, shield and bonuses, each built-in map’s wind and shell gravity, and each game mode’s starting settings and rewards. Each bot difficulty has settings for aim, spending, and when to use weapons and gear. Changes apply to new rooms. Campaign, challenge and tournament matches use the defaults.
- **Settings**: a notice for the first screen and when it shows, guests on or off, new rooms on or off, a time for maintenance to begin, the money a new room starts on, the most a bank can hold.
- **Export**: accounts, players, bank history, bans, mutes, reports, matches and the log as CSV, or everything as one JSON file. Never passwords.
- **Log**: what each admin did, and when.

There are three roles. A **user** plays. A **moderator** sees everything and keeps order: bans, mutes, reports, rooms and maps. An **admin** also makes and changes accounts, sets money, levels, ratings and settings, and exports.

The first admin is the built-in `admin` account. Its password is the secret `ADMIN_PASSWORD` (at least 24 characters), which always opens that account; the secret is never stored, so changing it takes effect at once:

- on your computer, put `ADMIN_PASSWORD=...` in a file called `.dev.vars` (it is not committed);
- on Cloudflare, run `npx wrangler secret put ADMIN_PASSWORD`.

Without the secret nobody can get in until it is set.

## Ranks and shooting

Every player has a rank that says how good they are at winning. Behind it is a skill estimate and a measure of how sure the game is of it: a new player moves fast and settles within a few matches, a settled player moves a little, and time away makes the game less sure again. The number shown, rank points, is the cautious figure (the estimate less twice the doubt), so a lucky newcomer cannot top the table.

- The first 5 rated matches are placement. After that a player holds one of seven ranks (Recruit, Gunner, Sergeant, Captain, Major, Colonel, General), each but the last in three divisions.
- A match is rated when it has at least one person and two players. The range, the daily and weekly challenges, the campaign, and a match someone brought banked money to are not rated.
- Bots count as opponents of fixed strength at half weight. Someone who leaves is placed last. Team matches are judged by the team's result. A pair who keep meeting, or a player who keeps playing bots, count for less after the third match of the day.
- A win goes on the weekly and season tables only when another person was beaten.
- A new month no longer pulls ratings back to the start: everyone's rank loosens a little instead.

Shooting is kept apart from rank. Each player has lifetime figures (hit rate, direct hits, first-shot hits, long shots, hits in strong wind, damage per shot, and a line per shell) and a Marksman grade from 0 to 100 built from their last 200 aimed shots. The grade never moves the rank.

Every day there are three missions, the same for everyone, drawn from those shooting counters: an easy one, a medium one and a hard one (land hits, deal damage, hit in a strong wind and so on). Finishing one pays experience (40, 70 or 120), and all three in one day pay 100 more. They move on in matches against other tanks that are played to the end, and change at midnight UTC. Progress is on the profile and on the results screen. The rules are in `src/shared/missions.ts`.

Open games are public rooms nobody hosts, in three sizes: Duel (2), Skirmish (up to 4) and Big battle (up to 8). A player takes a seat from the home screen and the game begins by itself: ten seconds after the last seat is taken, or a minute after enough are seated (2, 2 and 3), whichever comes first. Before it begins everyone has 15 seconds to press "I'm here"; whoever does not is left out, and the rest play if they are still enough. They are played on the room's money and count for rank like any match. The rules are in `src/shared/queue.ts`.

Clubs: a player can start one (a name, a 2 to 4 character tag, a colour, open or by request) or join one, and is in at most one. A club holds up to 30 members with an owner and officers; its points are the average rank points of its five best placed members. The tag shows before a member's name in rooms, matches and chat, and every member can open the club's own private room. The rules are in `src/shared/clubs.ts`, the storage in `src/server/clubBook.ts`.

Rank also shows and counts elsewhere:

- A small badge sits beside each person's name in the room, in the match and in chat, and each recent match on the profile says what it did to the rank.
- Reaching Sergeant, Captain and Major each opens a tank look (Whitewash paint, Command aerials, Sandbags).
- Quick match seats a player in a room near their own rank when there is one, and in any open room otherwise.
- A friend waiting in a public room can be joined from the profile. A private room is never shown: its code is the invitation.
- A match kept with "Share the whole match" gets a Watch link in its players' recent matches.

The rules are in `src/shared/skill.ts`, `tiers.ts`, `rated.ts` and `shooting.ts`.

## Other commands

- `npm test` runs the rule and server tests.
- `npm run typecheck` checks types for the client and the server.
- `npm run deploy` builds and publishes to your Cloudflare account (needs `npx wrangler login` first).

## Going live

Nothing here is done for you: publishing the game is a decision, so each step is one you take.

Before the first deploy:

1. `npm run typecheck` and `npm test` both pass. `tests/soak.test.ts` plays a full room of eight to the end on every map in every mode; if it fails, do not deploy.
2. `npx wrangler login`, once, with the Cloudflare account that will own the game.
3. `npx wrangler secret put ADMIN_PASSWORD` with a password of at least 24 characters. Without it nobody can open `/admin`, and no accounts can be made.
4. `npm run deploy`. The first deploy creates the storage for rooms, records, replays, tournaments and accounts (migrations `v1` to `v6` in `wrangler.jsonc`). Wrangler prints the address.
5. Once the address is known, write it into the link-preview picture in `index.html`: change `content="/share.jpg"` on the `og:image` line to the full address (for example `https://your-address/share.jpg`) and deploy again. Chat apps ignore a picture given without the full address, so until then a pasted room link shows the title and the line of text but no picture.

After it is up, check by hand: the first screen loads, a practice match can be played to its results, `/admin` opens with the password, and an account made there can log in on a second device and see its level.

To go back: `npx wrangler rollback` returns to the version before. Storage is not rolled back, so a deploy that added a table leaves it there, harmlessly.

What is sent to a new visitor (after `npm run build`, before compression): about 500 KB of game script, 670 KB of the 3D library, 50 KB of styles, and one 30 KB picture behind the loading screen. Pictures for menus, the shop and medals are fetched only when their screen is opened; all of them together are about 800 KB. If the first screen ever grows past 400 KB of pictures, that is the place to look.

Still only yours to do: say yes to the deploy, try it on a real phone, and merge the branch into `main`.

## How it is put together

- `src/shared` holds every game rule: terrain, ballistics, weapons, scoring, bots. It is deterministic and has no browser or server dependencies.
- `src/server` is a Cloudflare Worker. Each room is one Durable Object that runs the shared rules and tells every browser what happened. Accounts, sessions and bans live in one more (`accounts.ts`, with every rule in `accountBook.ts`).
- `src/client` is the Three.js front end. It never decides an outcome; it only draws what the server reports.

All models are built in code and all sounds are synthesised, so there are no asset files.
