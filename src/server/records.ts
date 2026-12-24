import { OOPS_KEPT, tidyOops } from '../shared/oops'
import { gainsOf, levelOf, metIn, startXp } from '../shared/level'
import { DurableObject } from 'cloudflare:workers'
import { isChallenge } from '../shared/daily'
import { START_RATING, rate, weekOf, type MatchResult, SEASON_PLACES, regress, seasonLabel, seasonOf } from '../shared/ranking'
import type { Env } from './index'

const KEEP_MATCHES = 5000
const ID = /^[0-9a-f]{16}$/

/**
 * The record books: every finished match, a rating for each player, the week's table and each day's challenge table.
 * There is one of these. Rooms write to it through the binding; the Worker's public routes read, and can erase one
 * player at that player's own request.
 */
export class Records extends DurableObject<Env> {
  private sql: SqlStorage

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, name TEXT NOT NULL, rating INTEGER NOT NULL, played INTEGER NOT NULL DEFAULT 0, won INTEGER NOT NULL DEFAULT 0, ranked INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS weekly (week INTEGER NOT NULL, id TEXT NOT NULL, wins INTEGER NOT NULL DEFAULT 0, played INTEGER NOT NULL DEFAULT 0, gain INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (week, id));
      CREATE TABLE IF NOT EXISTS daily (day TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, score INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (day, id));
      CREATE TABLE IF NOT EXISTS matches (n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, mode TEXT NOT NULL, map TEXT NOT NULL, ranked INTEGER NOT NULL, players TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS season (season INTEGER NOT NULL, id TEXT NOT NULL, wins INTEGER NOT NULL DEFAULT 0, played INTEGER NOT NULL DEFAULT 0, gain INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (season, id));
      CREATE TABLE IF NOT EXISTS honours (season INTEGER NOT NULL, place INTEGER NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (season, place));
      CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS seats (id TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (id, n));
      CREATE TABLE IF NOT EXISTS progress (id TEXT PRIMARY KEY, xp INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS oops (key TEXT PRIMARY KEY, msg TEXT NOT NULL, stack TEXT NOT NULL, page TEXT NOT NULL, ua TEXT NOT NULL, build TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 1, first INTEGER NOT NULL, last INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS friends (id TEXT NOT NULL, other TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY (id, other));
      CREATE TABLE IF NOT EXISTS met (id TEXT NOT NULL, other TEXT NOT NULL, name TEXT NOT NULL, games INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL, PRIMARY KEY (id, other));
      CREATE INDEX IF NOT EXISTS players_rating ON players (rating DESC);
    `)
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url), q = url.searchParams
    if (url.pathname === '/match' && req.method === 'POST') {
      const r = (await req.json()) as MatchResult
      if (!r || !Array.isArray(r.players) || r.players.length === 0 || r.players.length > 8) return new Response('bad result', { status: 400 })
      this.ctx.storage.transactionSync(() => this.write(r))
      return new Response('ok')
    }
    if (req.method === 'GET' && url.pathname === '/board' && q.get('span') === 'season') {
      // this month's table, and the top places of the month before
      const now = seasonOf(Date.now())
      return Response.json({
        season: seasonLabel(now),
        rows: this.sql.exec('SELECT p.id, p.name, p.rating, s.played, s.wins AS won, s.gain FROM season s JOIN players p ON p.id = s.id WHERE s.season = ? ORDER BY s.wins DESC, s.gain DESC, s.played ASC LIMIT 50', now).toArray(),
        last: this.sql.exec('SELECT place, id, name FROM honours WHERE season = ? ORDER BY place', now - 1).toArray(),
      })
    }
    if (req.method === 'GET' && url.pathname === '/board') {
      const rows = q.get('span') === 'week'
        ? this.sql.exec('SELECT p.id, p.name, p.rating, w.played, w.wins AS won, w.gain FROM weekly w JOIN players p ON p.id = w.id WHERE w.week = ? ORDER BY w.wins DESC, w.gain DESC, w.played ASC LIMIT 50', weekOf(Date.now())).toArray()
        : this.sql.exec('SELECT id, name, rating, ranked AS played, won FROM players WHERE ranked > 0 ORDER BY rating DESC, ranked DESC LIMIT 50').toArray()
      return Response.json({ rows })
    }
    if (req.method === 'GET' && url.pathname === '/daily') {
      const day = q.get('day')
      if (!isChallenge(day)) return Response.json({ rows: [] })
      return Response.json({ day, rows: this.sql.exec('SELECT id, name, score FROM daily WHERE day = ? ORDER BY score DESC, at ASC LIMIT 50', day).toArray() })
    }
    if (req.method === 'GET' && url.pathname === '/profile') {
      const id = q.get('id') ?? ''
      const me = ID.test(id) ? this.sql.exec('SELECT id, name, rating, played, won, ranked FROM players WHERE id = ?', id).toArray()[0] : null
      if (!me) return Response.json({ error: 'no such player' }, { status: 404 })
      const matches = this.sql.exec('SELECT m.at, m.mode, m.map, m.ranked, m.players FROM seats s JOIN matches m ON m.n = s.n WHERE s.id = ? ORDER BY m.n DESC LIMIT 10', id).toArray()
        .map(m => ({ ...m, ranked: !!m.ranked, players: JSON.parse(m.players as string) as unknown }))
      const above = this.sql.exec('SELECT COUNT(*) AS c FROM players WHERE ranked > 0 AND rating > ?', me.rating).one().c as number
      const xp = this.xpOf(id, me.played as number, me.won as number)
      return Response.json({ ...me, rank: (me.ranked as number) > 0 ? above + 1 : null, matches, xp, ...levelOf(xp) })
    }
    // friends: who this account asked for, and who asked for it. The Worker has checked who is asking and that both are accounts.
    if (req.method === 'GET' && url.pathname === '/friends') {
      const id = q.get('id') ?? ''
      if (!ID.test(id)) return Response.json({ mine: [], theirs: [] })
      const col = (sql: string) => this.sql.exec(sql, id).toArray().map(r => r.x as string)
      return Response.json({ mine: col('SELECT other AS x FROM friends WHERE id = ? ORDER BY since'), theirs: col('SELECT id AS x FROM friends WHERE other = ? ORDER BY since') })
    }
    if (req.method === 'POST' && url.pathname === '/friends') {
      const id = q.get('id') ?? '', other = q.get('other') ?? ''
      if (!ID.test(id) || !ID.test(other) || id === other) return new Response('bad id', { status: 400 })
      if (q.get('op') === 'add') this.sql.exec('INSERT OR IGNORE INTO friends (id, other, since) VALUES (?, ?, ?)', id, other, Date.now())
      // taking someone off undoes it for both, so nobody is left asking for someone who has let them go
      else this.sql.exec('DELETE FROM friends WHERE (id = ? AND other = ?) OR (id = ? AND other = ?)', id, other, other, id)
      return new Response('ok')
    }
    // the people this player has met: the Worker asks only for the one who is asking
    if (req.method === 'GET' && url.pathname === '/met') {
      const id = q.get('id') ?? ''
      if (!ID.test(id)) return Response.json({ rows: [] })
      return Response.json({ rows: this.sql.exec('SELECT other AS id, name, games, last FROM met WHERE id = ? ORDER BY last DESC LIMIT 20', id).toArray() })
    }
    // ---------- for the operator's page only: the Worker checks who is asking before it asks ----------
    if (req.method === 'GET' && url.pathname === '/admin/stats') {
      const now = Date.now(), count = (sql: string, ...a: (string | number)[]) => this.sql.exec(sql, ...a).one().c as number
      return Response.json({
        players: count('SELECT COUNT(*) AS c FROM players'), rated: count('SELECT COUNT(*) AS c FROM players WHERE ranked > 0'),
        seenDay: count('SELECT COUNT(*) AS c FROM players WHERE seen > ?', now - 86_400_000), seenWeek: count('SELECT COUNT(*) AS c FROM players WHERE seen > ?', now - 7 * 86_400_000),
        matches: count('SELECT COUNT(*) AS c FROM matches'), matchesDay: count('SELECT COUNT(*) AS c FROM matches WHERE at > ?', now - 86_400_000), matchesWeek: count('SELECT COUNT(*) AS c FROM matches WHERE at > ?', now - 7 * 86_400_000),
      })
    }
    // for the panel's charts: how many matches were finished each day, and by how many different people
    if (req.method === 'GET' && url.pathname === '/admin/daily') {
      const since = Date.now() - 90 * 86_400_000, days = new Map<string, { matches: number; ids: Set<string> }>()
      for (const m of this.sql.exec('SELECT at, players FROM matches WHERE at > ?', since)) {
        const day = new Date(m.at as number).toISOString().slice(0, 10), d = days.get(day) ?? { matches: 0, ids: new Set<string>() }
        d.matches++
        for (const p of JSON.parse(m.players as string) as { id?: string }[]) if (p.id) d.ids.add(p.id)
        days.set(day, d)
      }
      return Response.json({ days: Object.fromEntries([...days].map(([day, d]) => [day, { matches: d.matches, players: d.ids.size }])) })
    }
    if (req.method === 'GET' && url.pathname === '/admin/players') {
      const find = (q.get('q') ?? '').trim().toLowerCase().replace(/[%_]/g, '').slice(0, 24)
      const rows = this.sql.exec("SELECT id, name, rating, played, won, ranked, seen FROM players WHERE ? = '' OR LOWER(name) LIKE ? OR id LIKE ? ORDER BY seen DESC LIMIT ?", find, `%${find}%`, `${find}%`, q.has('all') ? 20000 : 200).toArray()
      // experience is the other half of a player's standing: someone from before it was kept is shown what their matches would have paid
      const xps = new Map(this.sql.exec('SELECT id, xp FROM progress').toArray().map(r => [r.id as string, r.xp as number]))
      return Response.json({ players: rows.map(p => { const xp = xps.get(p.id as string) ?? startXp(p.played as number, p.won as number); return { ...p, xp, level: levelOf(xp).level } }) })
    }
    // a browser reports that the game broke on it. The same fault is counted, not stored again; the report names nobody
    if (req.method === 'POST' && url.pathname === '/oops') {
      const r = tidyOops(await req.json().catch(() => null))
      if (!r) return new Response('bad report', { status: 400 })
      const now = Date.now()
      this.sql.exec('INSERT INTO oops (key, msg, stack, page, ua, build, n, first, last) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT (key) DO UPDATE SET n = n + 1, last = excluded.last, ua = excluded.ua, build = excluded.build, page = excluded.page', r.key, r.msg, r.stack, r.page, r.ua, r.build, now, now)
      this.sql.exec('DELETE FROM oops WHERE key NOT IN (SELECT key FROM oops ORDER BY last DESC LIMIT ?)', OOPS_KEPT)
      return new Response('ok')
    }
    if (req.method === 'GET' && url.pathname === '/admin/oops') return Response.json({ errors: this.sql.exec('SELECT key, msg, stack, page, ua, build, n, first, last FROM oops ORDER BY last DESC LIMIT ?', OOPS_KEPT).toArray() })
    if (req.method === 'POST' && url.pathname === '/admin/oops/clear') { this.sql.exec('DELETE FROM oops'); return Response.json({ ok: true }) }
    if (req.method === 'GET' && url.pathname === '/admin/matches') {
      const rows = this.sql.exec('SELECT n, at, mode, map, ranked, players FROM matches ORDER BY n DESC LIMIT 100').toArray()
        .map(m => ({ ...m, ranked: !!m.ranked, players: JSON.parse(m.players as string) as unknown }))
      return Response.json({ matches: rows })
    }
    if (req.method === 'POST' && url.pathname === '/admin/rating') {
      const id = q.get('id') ?? '', rating = Math.round(Number(q.get('rating')))
      if (!ID.test(id) || !Number.isFinite(rating) || rating < 0 || rating > 5000) return new Response('bad request', { status: 400 })
      this.sql.exec('UPDATE players SET rating = ? WHERE id = ?', rating, id)
      return new Response('ok')
    }
    if (req.method === 'POST' && url.pathname === '/admin/xp') {
      const id = q.get('id') ?? '', xp = Math.round(Number(q.get('xp')))
      if (!ID.test(id) || !Number.isFinite(xp) || xp < 0 || xp > 10_000_000) return new Response('bad request', { status: 400 })
      this.sql.exec('INSERT INTO progress (id, xp) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET xp = ?', id, xp, xp)
      return new Response('ok')
    }
    if (req.method === 'POST' && url.pathname === '/admin/rename') {
      const id = q.get('id') ?? '', name = (q.get('name') ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24)
      if (!ID.test(id) || !name) return new Response('bad request', { status: 400 })
      this.sql.exec('UPDATE players SET name = ? WHERE id = ?', name, id)
      this.sql.exec('UPDATE daily SET name = ? WHERE id = ?', name, id)
      return new Response('ok')
    }
    if (req.method === 'POST' && url.pathname === '/forget') {
      const id = q.get('id') ?? ''
      if (!ID.test(id)) return new Response('bad id', { status: 400 })
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("UPDATE honours SET id = '', name = 'A player' WHERE id = ?", id)
        for (const table of ['players', 'weekly', 'season', 'daily', 'seats', 'progress', 'met']) this.sql.exec(`DELETE FROM ${table} WHERE id = ?`, id)
        // nor do the people they met keep them on their lists
        this.sql.exec('DELETE FROM met WHERE other = ?', id)
        this.sql.exec('DELETE FROM friends WHERE id = ? OR other = ?', id, id)
        // old matches stay for the others who played in them, with this player's name and id taken out
        for (const m of this.sql.exec("SELECT n, players FROM matches WHERE players LIKE ?", `%"${id}"%`).toArray()) {
          const players = (JSON.parse(m.players as string) as { id: string; name: string }[]).map(p => (p.id === id ? { ...p, id: '', name: 'A player' } : p))
          this.sql.exec('UPDATE matches SET players = ? WHERE n = ?', JSON.stringify(players), m.n)
        }
      })
      return new Response('ok')
    }
    return new Response('not found', { status: 404 })
  }

  /** The first match of a new month closes the one before: its top places are written down and every rating eases back toward the start. */
  private turnSeason(season: number): void {
    const was = this.sql.exec("SELECT value FROM state WHERE key = 'season'").toArray()[0]?.value as number | undefined
    if (was !== undefined && season <= was) return
    this.sql.exec("INSERT INTO state (key, value) VALUES ('season', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", season)
    if (was === undefined) return
    const top = this.sql.exec('SELECT s.id, p.name FROM season s JOIN players p ON p.id = s.id WHERE s.season = ? ORDER BY s.wins DESC, s.gain DESC, s.played ASC LIMIT ?', was, SEASON_PLACES).toArray()
    top.forEach((row, i) => this.sql.exec('INSERT OR REPLACE INTO honours (season, place, id, name) VALUES (?, ?, ?, ?)', was, i + 1, row.id, row.name))
    for (const p of this.sql.exec('SELECT id, rating FROM players WHERE ranked > 0').toArray()) this.sql.exec('UPDATE players SET rating = ? WHERE id = ?', regress(p.rating as number), p.id)
    this.sql.exec('DELETE FROM season WHERE season < ?', season - 2)
    this.sql.exec('DELETE FROM honours WHERE season < ?', season - 12)
  }

  /** A player's experience. Someone with a record from before it was kept starts from what those matches would have paid. */
  private xpOf(id: string, played: number, won: number): number {
    const row = this.sql.exec('SELECT xp FROM progress WHERE id = ?', id).toArray()[0]
    return row ? (row.xp as number) : startXp(played, won)
  }

  private write(r: MatchResult): void {
    const at = Number.isFinite(r.at) ? r.at : Date.now(), week = weekOf(at), season = seasonOf(at)
    this.turnSeason(season)
    const people = r.players.filter(p => !p.bot && ID.test(p.id))
    const name = (s: unknown) => String(s ?? 'Player').slice(0, 24)
    for (const p of people) {
      this.sql.exec('INSERT INTO players (id, name, rating, seen) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, seen = excluded.seen', p.id, name(p.name), START_RATING, at)
    }
    // experience is the server's to give: it is worked out here from the room's own result and from nothing a browser says
    for (const g of gainsOf(r)) {
      const was = this.sql.exec('SELECT played, won FROM players WHERE id = ?', g.id).one()
      this.sql.exec('INSERT INTO progress (id, xp) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET xp = xp + ?', g.id, this.xpOf(g.id, was.played as number, was.won as number) + g.xp, g.xp)
    }
    for (const m of metIn(r)) this.sql.exec('INSERT INTO met (id, other, name, games, last) VALUES (?, ?, ?, 1, ?) ON CONFLICT (id, other) DO UPDATE SET name = excluded.name, games = games + 1, last = excluded.last', m.id, m.other, name(m.name), at)
    // the range and the daily challenge are scores, not matches won or lost
    const counts = r.mode !== 'range' && !r.daily && r.players.length > 1
    if (counts) for (const p of people) this.sql.exec('UPDATE players SET played = played + 1, won = won + ? WHERE id = ?', p.place === 1 ? 1 : 0, p.id)
    if (r.ranked && people.length === r.players.length && people.length >= 2) {
      const ratings: Record<string, number> = {}
      for (const p of people) ratings[p.id] = this.sql.exec('SELECT rating FROM players WHERE id = ?', p.id).one().rating as number
      const delta = rate(ratings, people)
      for (const p of people) {
        this.sql.exec('UPDATE players SET rating = rating + ?, ranked = ranked + 1 WHERE id = ?', delta[p.id], p.id)
        this.sql.exec('INSERT INTO season (season, id, wins, played, gain) VALUES (?, ?, ?, 1, ?) ON CONFLICT (season, id) DO UPDATE SET wins = wins + excluded.wins, played = played + 1, gain = gain + excluded.gain', season, p.id, p.place === 1 ? 1 : 0, delta[p.id])
        this.sql.exec('INSERT INTO weekly (week, id, wins, played, gain) VALUES (?, ?, ?, 1, ?) ON CONFLICT (week, id) DO UPDATE SET wins = wins + excluded.wins, played = played + 1, gain = gain + excluded.gain', week, p.id, p.place === 1 ? 1 : 0, delta[p.id])
      }
    }
    if (isChallenge(r.daily)) for (const p of people) {
      this.sql.exec('INSERT INTO daily (day, id, name, score, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (day, id) DO UPDATE SET score = excluded.score, name = excluded.name, at = excluded.at WHERE excluded.score > daily.score', r.daily, p.id, name(p.name), Math.round(p.score), at)
    }
    const players = r.players.map(p => ({ id: p.bot ? '' : p.id, name: name(p.name), score: Math.round(p.score), place: p.place, bot: p.bot ? 1 : 0 }))
    const n = this.sql.exec('INSERT INTO matches (at, mode, map, ranked, players) VALUES (?, ?, ?, ?, ?) RETURNING n', at, String(r.mode).slice(0, 12), String(r.map).slice(0, 12), r.ranked ? 1 : 0, JSON.stringify(players)).one().n as number
    for (const p of people) this.sql.exec('INSERT OR IGNORE INTO seats (id, n) VALUES (?, ?)', p.id, n)
    if (n % 100 === 0) {
      this.sql.exec('DELETE FROM matches WHERE n <= ?', n - KEEP_MATCHES)
      this.sql.exec('DELETE FROM seats WHERE n <= ?', n - KEEP_MATCHES)
      this.sql.exec('DELETE FROM weekly WHERE week < ?', week - 8)
      this.sql.exec("DELETE FROM daily WHERE day < ? AND day NOT LIKE 'wk-%'", new Date(at - 60 * 86_400_000).toISOString().slice(0, 10))
      this.sql.exec("DELETE FROM daily WHERE day LIKE 'wk-%' AND at < ?", at - 60 * 86_400_000)
    }
  }
}
