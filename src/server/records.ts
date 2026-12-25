import { advance, cleanProgress, missionView, missionsFor } from '../shared/missions'
import { REPLAY_CODE } from '../shared/replay'
import { OOPS_KEPT, tidyOops } from '../shared/oops'
import { gainsOf, levelOf, metIn, startXp } from '../shared/level'
import { DurableObject } from 'cloudflare:workers'
import { dayOf, isChallenge } from '../shared/daily'
import { START_RATING, weekOf, type MatchResult, SEASON_PLACES, seasonLabel, seasonOf } from '../shared/ranking'
import { applyResult, migrate, profileRank, soften, type Book } from '../shared/rated'
import { PLACEMENT, rankChange, rankOf } from '../shared/tiers'
import { BOT, RD_MAX, START } from '../shared/skill'
import { MARKSMAN_SHOTS, addShooting, cleanShooting, emptyShooting, figures, grade, keepShooting } from '../shared/shooting'
import type { Env } from './index'
import { CLUB_TABLES, ClubBook } from './clubBook'

const KEEP_MATCHES = 5000
const ID = /^[0-9a-f]{16}$/

/** rating changes remembered for each player, for the chart on their profile */
const KEEP_LOG = 50

/** stored text back as a value; anything unreadable is nothing */
function parse(text: unknown): unknown {
  try { return typeof text === 'string' ? JSON.parse(text) : null } catch { return null }
}
const letterOf = (score: number) => (score >= 85 ? 'S' : score >= 70 ? 'A' : score >= 55 ? 'B' : score >= 40 ? 'C' : 'D')

/** A table row with the player's rank worked out, and the working figures taken off. */
function standing(row: Record<string, SqlStorageValue>): Record<string, unknown> {
  const { rd, tier, ranked, ...rest } = row
  const rank = rankOf({ r: row.rating as number, rd: rd as number }, ranked as number, tier as string)
  return { ...rest, rating: Math.round(row.rating as number), points: rank.points, tier: rank.tier, division: rank.division, placed: rank.placed }
}

/**
 * The record books: every finished match, a rating for each player, the week's table and each day's challenge table.
 * There is one of these. Rooms write to it through the binding; the Worker's public routes read, and can erase one
 * player at that player's own request.
 */
export class Records extends DurableObject<Env> {
  private sql: SqlStorage
  private clubs: ClubBook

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
      CREATE TABLE IF NOT EXISTS rating_log (id TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL, points INTEGER NOT NULL, delta INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', moved TEXT NOT NULL DEFAULT '', PRIMARY KEY (id, n));
      CREATE TABLE IF NOT EXISTS shooting (id TEXT PRIMARY KEY, total TEXT NOT NULL, recent TEXT NOT NULL, shots INTEGER NOT NULL DEFAULT 0, grade INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS pairs (day TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, a, b));
    `)
    // ratings from before doubt was kept: the number stays, and the more matches behind it the surer we start
    if (!this.sql.exec("SELECT value FROM state WHERE key = 'skill_v1'").toArray().length) {
      ctx.storage.transactionSync(() => {
        const has = new Set(this.sql.exec("SELECT name FROM pragma_table_info('players')").toArray().map(c => c.name as string))
        if (!has.has('rd')) this.sql.exec(`ALTER TABLE players ADD COLUMN rd REAL NOT NULL DEFAULT ${RD_MAX}`)
        if (!has.has('rated_at')) this.sql.exec('ALTER TABLE players ADD COLUMN rated_at INTEGER NOT NULL DEFAULT 0')
        if (!has.has('tier')) this.sql.exec("ALTER TABLE players ADD COLUMN tier TEXT NOT NULL DEFAULT ''")
        if (!has.has('peak')) this.sql.exec('ALTER TABLE players ADD COLUMN peak INTEGER NOT NULL DEFAULT 0')
        for (const row of this.sql.exec('SELECT id, rating, ranked FROM players WHERE ranked > 0').toArray()) {
          this.sql.exec('UPDATE players SET rd = ? WHERE id = ?', migrate(row.rating as number, row.ranked as number).rd, row.id)
        }
        this.sql.exec("INSERT INTO state (key, value) VALUES ('skill_v1', 1)")
      })
    }
    // how far each player is with the day's missions
    this.sql.exec('CREATE TABLE IF NOT EXISTS missions (day TEXT NOT NULL, id TEXT NOT NULL, progress TEXT NOT NULL, PRIMARY KEY (day, id))')
    // kept replays that are to be taken away and have not yet been confirmed gone
    this.sql.exec('CREATE TABLE IF NOT EXISTS drops (code TEXT PRIMARY KEY)')
    // clubs live here too: their points come from their members' ranks
    this.sql.exec(CLUB_TABLES)
    this.clubs = new ClubBook(this.sql, fn => ctx.storage.transactionSync(fn))
    // the replay a match was kept under, for books begun before matches had one
    if (!this.sql.exec("SELECT name FROM pragma_table_info('matches') WHERE name = 'replay'").toArray().length) this.sql.exec('ALTER TABLE matches ADD COLUMN replay TEXT')
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url), q = url.searchParams
    if (url.pathname.startsWith('/club')) return this.clubs.handle(req, url)
    // the replay store has taken these away: they come off the list of those still to go
    if (url.pathname === '/dropped' && req.method === 'POST') {
      const codes = ((await req.json().catch(() => [])) as unknown[]).filter((c): c is string => typeof c === 'string' && REPLAY_CODE.test(c)).slice(0, 500)
      for (const code of codes) this.sql.exec('DELETE FROM drops WHERE code = ?', code)
      return new Response('ok')
    }
    // a finished match was kept as a replay: its row says so, for one of its own players only, and only once
    if (url.pathname === '/kept' && req.method === 'POST') {
      const at = Number(q.get('at')), code = q.get('code') ?? '', who = q.get('who') ?? ''
      if (!Number.isFinite(at) || !REPLAY_CODE.test(code) || !ID.test(who)) return new Response('bad request', { status: 400 })
      this.sql.exec('UPDATE matches SET replay = ? WHERE at = ? AND replay IS NULL AND n IN (SELECT n FROM seats WHERE id = ?)', code, at, who)
      return new Response('ok')
    }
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
        rows: this.sql.exec('SELECT p.id, p.name, p.rating, p.rd, p.ranked, p.tier, s.played, s.wins AS won, s.gain FROM season s JOIN players p ON p.id = s.id WHERE s.season = ? ORDER BY s.wins DESC, s.gain DESC, s.played ASC LIMIT 50', now).toArray().map(standing),
        last: this.sql.exec('SELECT place, id, name FROM honours WHERE season = ? ORDER BY place', now - 1).toArray(),
      })
    }
    // the best shots: graded on their last couple of hundred, and only once there are enough to judge by
    if (req.method === 'GET' && url.pathname === '/board' && q.get('span') === 'marksman') {
      const rows = this.sql.exec('SELECT p.id, p.name, p.rating, p.rd, p.ranked, p.tier, s.grade, s.total FROM shooting s JOIN players p ON p.id = s.id WHERE s.shots >= ? ORDER BY s.grade DESC, s.shots DESC LIMIT 50', MARKSMAN_SHOTS).toArray()
        .map(({ total, ...row }) => { const f = figures(cleanShooting(parse(total))); return { ...standing(row), letter: letterOf(row.grade as number), hitRate: f.hitRate, shots: cleanShooting(parse(total)).shots } })
      return Response.json({ rows })
    }
    if (req.method === 'GET' && url.pathname === '/board') {
      const rows = q.get('span') === 'week'
        ? this.sql.exec('SELECT p.id, p.name, p.rating, p.rd, p.ranked, p.tier, w.played, w.wins AS won, w.gain FROM weekly w JOIN players p ON p.id = w.id WHERE w.week = ? ORDER BY w.wins DESC, w.gain DESC, w.played ASC LIMIT 50', weekOf(Date.now())).toArray().map(standing)
        : this.sql.exec('SELECT id, name, rating, rd, ranked, tier, ranked AS played, won FROM players WHERE ranked >= ? ORDER BY (rating - 2 * rd) DESC, ranked DESC LIMIT 50', PLACEMENT).toArray().map(standing)
      return Response.json({ rows })
    }
    if (req.method === 'GET' && url.pathname === '/daily') {
      const day = q.get('day')
      if (!isChallenge(day)) return Response.json({ rows: [] })
      return Response.json({ day, rows: this.sql.exec('SELECT id, name, score FROM daily WHERE day = ? ORDER BY score DESC, at ASC LIMIT 50', day).toArray() })
    }
    if (req.method === 'GET' && url.pathname === '/profile') {
      const id = q.get('id') ?? ''
      const me = ID.test(id) ? this.sql.exec('SELECT id, name, rating, rd, tier, peak, played, won, ranked FROM players WHERE id = ?', id).toArray()[0] : null
      if (!me) return Response.json({ error: 'no such player' }, { status: 404 })
      // what each match did to their rank points rides along; an unrated match has no row in the log and so no change
      const matches = this.sql.exec(`SELECT m.at, m.mode, m.map, m.ranked, m.players, ${q.get('own') === '1' ? 'm.replay' : 'NULL AS replay'}, l.delta FROM seats s JOIN matches m ON m.n = s.n LEFT JOIN rating_log l ON l.id = s.id AND l.n = s.n WHERE s.id = ? ORDER BY m.n DESC LIMIT 10`, id).toArray()
        .map(m => ({ ...m, ranked: !!m.ranked, players: JSON.parse(m.players as string) as unknown }))
      const rated = me.ranked as number, mine = (me.rating as number) - 2 * (me.rd as number)
      const above = this.sql.exec('SELECT COUNT(*) AS c FROM players WHERE ranked >= ? AND (rating - 2 * rd) > ?', PLACEMENT, mine).one().c as number
      const log = this.sql.exec('SELECT at, points, delta, note, moved FROM rating_log WHERE id = ? ORDER BY n DESC LIMIT 30', id).toArray() as unknown as { at: number; points: number; delta: number; note: string; moved: string }[]
      const xp = this.xpOf(id, me.played as number, me.won as number)
      const { rd: _rd, tier: _tier, ...shown } = me
      return Response.json({
        ...shown, rating: Math.round(me.rating as number), rank: rated >= PLACEMENT ? above + 1 : null, matches, xp, ...levelOf(xp),
        standing: profileRank({ rating: me.rating as number, rd: me.rd as number, ranked: rated, tier: me.tier as string }, log.map(l => ({ at: l.at, points: l.points, delta: l.delta }))),
        last: log[0] ?? null,
        shooting: this.shootingOf(id),
        // today's missions are the player's own business: shown on their own page only
        ...(q.get('own') === '1' ? { club: this.clubs.of(id) ?? undefined, clubInvites: this.clubs.invitesOf(id), missions: missionView(dayOf(Date.now()), cleanProgress(this.sql.exec('SELECT progress FROM missions WHERE day = ? AND id = ?', dayOf(Date.now()), id).toArray()[0]?.progress)) } : {}),
      })
    }
    // the rank of each player in a room, for the badge by their seat
    if (req.method === 'GET' && url.pathname === '/ranks') {
      const ids = [...new Set((q.get('ids') ?? '').split(','))].filter(id => ID.test(id)).slice(0, 8)
      const out: Record<string, unknown> = {}
      for (const id of ids) {
        const row = this.sql.exec('SELECT rating, rd, ranked, tier FROM players WHERE id = ?', id).toArray()[0]
        // their club's tag and colour ride along, for the same badge; and which club it is, for the room of a club match
        const club = this.clubs.of(id)
        if (row) out[id] = { ...rankOf({ r: row.rating as number, rd: row.rd as number }, row.ranked as number, row.tier as string), ...(club ? { tag: club.tag, clubColour: club.colour, club: club.id } : {}) }
        // a club member who has not finished a match yet still wears the tag, on the blank plate of someone unplaced
        else if (club) out[id] = { ...rankOf(START, 0, ''), tag: club.tag, clubColour: club.colour, club: club.id }
      }
      return Response.json({ ranks: out })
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
      const rows = this.sql.exec("SELECT id, name, CAST(ROUND(rating) AS INTEGER) AS rating, played, won, ranked, seen FROM players WHERE ? = '' OR LOWER(name) LIKE ? OR id LIKE ? ORDER BY seen DESC LIMIT ?", find, `%${find}%`, `${find}%`, q.has('all') ? 20000 : 200).toArray()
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
      // a rating set by hand is one we are told to believe: the doubt stays as it was unless it is given too
      const rd = q.has('rd') ? Number(q.get('rd')) : null
      if (rd !== null && !(rd >= 0 && rd <= RD_MAX)) return new Response('bad request', { status: 400 })
      this.sql.exec("UPDATE players SET rating = ?, tier = '' WHERE id = ?", rating, id)
      if (rd !== null) this.sql.exec('UPDATE players SET rd = ? WHERE id = ?', rd, id)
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
      // the whole matches they were in that were kept to watch: the caller takes those out of the replay store
      const replays: string[] = []
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("UPDATE honours SET id = '', name = 'A player' WHERE id = ?", id)
        for (const table of ['players', 'weekly', 'season', 'daily', 'seats', 'progress', 'met', 'rating_log', 'shooting', 'missions']) this.sql.exec(`DELETE FROM ${table} WHERE id = ?`, id)
        this.sql.exec('DELETE FROM pairs WHERE a = ? OR b = ?', id, id)
        // nor do the people they met keep them on their lists
        this.sql.exec('DELETE FROM met WHERE other = ?', id)
        this.sql.exec('DELETE FROM friends WHERE id = ? OR other = ?', id, id)
        // their club passes to the next in line, or goes with them if they were the last in it
        this.clubs.forget(id)
        // old matches stay for the others who played in them, with this player's name and id taken out
        for (const m of this.sql.exec("SELECT n, players, replay FROM matches WHERE players LIKE ?", `%"${id}"%`).toArray()) {
          if (typeof m.replay === 'string' && REPLAY_CODE.test(m.replay)) this.sql.exec('INSERT OR IGNORE INTO drops (code) VALUES (?)', m.replay)
          const players = (JSON.parse(m.players as string) as { id: string; name: string }[]).map(p => (p.id === id ? { ...p, id: '', name: 'A player' } : p))
          // the link to a kept replay goes too: it would lead back to the match they asked to be taken out of
          this.sql.exec('UPDATE matches SET players = ?, replay = NULL WHERE n = ?', JSON.stringify(players), m.n)
        }
        // with any an earlier erasure could not finish: they stay on the list until the caller says they are gone
        for (const row of this.sql.exec('SELECT code FROM drops').toArray()) replays.push(row.code as string)
      })
      return Response.json({ replays })
    }
    return new Response('not found', { status: 404 })
  }

  /** The first match of a new month closes the one before: its top places are written down and everyone's rank loosens a little, so the new one's first matches count for more. */
  private turnSeason(season: number): void {
    const was = this.sql.exec("SELECT value FROM state WHERE key = 'season'").toArray()[0]?.value as number | undefined
    if (was !== undefined && season <= was) return
    this.sql.exec("INSERT INTO state (key, value) VALUES ('season', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", season)
    if (was === undefined) return
    const top = this.sql.exec('SELECT s.id, p.name FROM season s JOIN players p ON p.id = s.id WHERE s.season = ? ORDER BY s.wins DESC, s.gain DESC, s.played ASC LIMIT ?', was, SEASON_PLACES).toArray()
    top.forEach((row, i) => this.sql.exec('INSERT OR REPLACE INTO honours (season, place, id, name) VALUES (?, ?, ?, ?)', was, i + 1, row.id, row.name))
    for (const p of this.sql.exec('SELECT id, rating, rd FROM players WHERE ranked > 0').toArray()) this.sql.exec('UPDATE players SET rd = ? WHERE id = ?', soften({ r: p.rating as number, rd: p.rd as number }).rd, p.id)
    this.sql.exec('DELETE FROM season WHERE season < ?', season - 2)
    this.sql.exec('DELETE FROM honours WHERE season < ?', season - 12)
  }

  /** What a profile shows of a player's shooting: the lifetime figures, and the grade their recent matches earn. */
  private shootingOf(id: string): unknown {
    const row = this.sql.exec('SELECT total, recent FROM shooting WHERE id = ?', id).toArray()[0]
    const total = cleanShooting(parse(row?.total)), recent = parse(row?.recent)
    const sum = (Array.isArray(recent) ? recent.map(cleanShooting) : []).reduce(addShooting, emptyShooting())
    return { total, figures: figures(total), grade: grade(sum), recentShots: sum.shots, needs: MARKSMAN_SHOTS }
  }

  /** A player's experience. Someone with a record from before it was kept starts from what those matches would have paid. */
  private xpOf(id: string, played: number, won: number): number {
    const row = this.sql.exec('SELECT xp FROM progress WHERE id = ?', id).toArray()[0]
    return row ? (row.xp as number) : startXp(played, won)
  }

  /** Moves the rating of each person in a match that counts, and writes down what it did for their history and the tables. */
  private rate(r: MatchResult, ids: string[], at: number, n: number): void {
    if (!r.ranked || !ids.length) return
    const day = new Date(at).toISOString().slice(0, 10), week = weekOf(at), season = seasonOf(at)
    const books: Record<string, Book> = Object.create(null) as Record<string, Book>
    for (const id of ids) {
      const row = this.sql.exec('SELECT rating, rd, ranked, rated_at, tier FROM players WHERE id = ?', id).one()
      books[id] = { skill: { r: row.rating as number, rd: row.rd as number }, rated: row.ranked as number, last: row.rated_at as number, tier: row.tier as string }
    }
    // how often each pair has met today: after a few, their matches count for less
    const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
    const met = new Map<string, number>()
    for (const a of ids) for (const b of ids) if (a < b) met.set(key(a, b), (this.sql.exec('SELECT n FROM pairs WHERE day = ? AND a = ? AND b = ?', day, a, b).toArray()[0]?.n as number | undefined) ?? 0)
    // bots are one opponent for this: a day of matches against them counts for less and less
    const bots = r.players.some(p => p.bot)
    if (bots) for (const a of ids) met.set(key(a, BOT), (this.sql.exec('SELECT n FROM pairs WHERE day = ? AND a = ? AND b = ?', day, a, BOT).toArray()[0]?.n as number | undefined) ?? 0)
    const out = applyResult({ ...r, at, players: r.players.filter(p => p.bot || ids.includes(p.id)) }, books, (a, b) => met.get(key(a, b)) ?? 0)
    for (const p of r.players) {
      const x = p.bot ? undefined : out[p.id]
      if (!x || !ids.includes(p.id)) continue
      const won = x.win ? 1 : 0, moved = x.before.placed && x.after.placed ? rankChange(x.before, x.after) ?? '' : ''
      this.sql.exec('UPDATE players SET rating = ?, rd = ?, rated_at = ?, tier = ?, peak = MAX(peak, ?), ranked = ranked + 1 WHERE id = ?', x.skill.r, x.skill.rd, at, x.after.tier, x.after.placed ? x.after.points : 0, p.id)
      this.sql.exec('INSERT OR REPLACE INTO rating_log (id, n, at, points, delta, note, moved) VALUES (?, ?, ?, ?, ?, ?, ?)', p.id, n, at, x.after.points, x.delta, x.note ?? '', moved)
      this.sql.exec('DELETE FROM rating_log WHERE id = ? AND n <= (SELECT n FROM rating_log WHERE id = ? ORDER BY n DESC LIMIT 1 OFFSET ?)', p.id, p.id, KEEP_LOG)
      this.sql.exec('INSERT INTO season (season, id, wins, played, gain) VALUES (?, ?, ?, 1, ?) ON CONFLICT (season, id) DO UPDATE SET wins = wins + excluded.wins, played = played + 1, gain = gain + excluded.gain', season, p.id, won, x.delta)
      this.sql.exec('INSERT INTO weekly (week, id, wins, played, gain) VALUES (?, ?, ?, 1, ?) ON CONFLICT (week, id) DO UPDATE SET wins = wins + excluded.wins, played = played + 1, gain = gain + excluded.gain', week, p.id, won, x.delta)
    }
    for (const a of ids) for (const b of bots ? [...ids, BOT] : ids) if (a < b || b === BOT) this.sql.exec('INSERT INTO pairs (day, a, b, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, a, b) DO UPDATE SET n = n + 1', day, a, b)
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
    // experience already held is pinned first, so a match counted here cannot be read back later as experience earned
    for (const p of people) {
      const was = this.sql.exec('SELECT played, won FROM players WHERE id = ?', p.id).one()
      this.sql.exec('INSERT OR IGNORE INTO progress (id, xp) VALUES (?, ?)', p.id, this.xpOf(p.id, was.played as number, was.won as number))
    }
    // nobody wins a match they walked out of
    if (counts) for (const p of people) this.sql.exec('UPDATE players SET played = played + 1, won = won + ? WHERE id = ?', p.place === 1 && p.finished !== false ? 1 : 0, p.id)
    if (isChallenge(r.daily)) for (const p of people) {
      this.sql.exec('INSERT INTO daily (day, id, name, score, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (day, id) DO UPDATE SET score = excluded.score, name = excluded.name, at = excluded.at WHERE excluded.score > daily.score', r.daily, p.id, name(p.name), Math.round(p.score), at)
    }
    const players = r.players.map(p => ({ id: p.bot ? '' : p.id, name: name(p.name), score: Math.round(p.score), place: p.place, bot: p.bot ? 1 : 0 }))
    const n = this.sql.exec('INSERT INTO matches (at, mode, map, ranked, players) VALUES (?, ?, ?, ?, ?) RETURNING n', at, String(r.mode).slice(0, 12), String(r.map).slice(0, 12), r.ranked ? 1 : 0, JSON.stringify(players)).one().n as number
    for (const p of people) this.sql.exec('INSERT OR IGNORE INTO seats (id, n) VALUES (?, ?)', p.id, n)
    this.rate(r, people.map(p => p.id), at, n)
    // one club against another: the match is counted between the two, and its challenge is finished
    this.clubs.warDone((r as MatchResult & { clubMatch?: unknown }).clubMatch, at)
    // shooting is kept from real matches: the range and the daily challenge are target practice
    if (counts) for (const p of people) {
      if (!p.shooting) continue
      // the day's missions move on with what this match counted; walking out of a match earns nothing toward them
      if (p.finished !== false) {
        const day = dayOf(at), had = this.sql.exec('SELECT progress FROM missions WHERE day = ? AND id = ?', day, p.id).toArray()[0]
        const step = advance(missionsFor(day), cleanProgress(had?.progress), cleanShooting(p.shooting))
        this.sql.exec('INSERT INTO missions (day, id, progress) VALUES (?, ?, ?) ON CONFLICT (day, id) DO UPDATE SET progress = excluded.progress', day, p.id, JSON.stringify(step.progress))
        // experience already held was pinned above, so this only ever adds to it
        if (step.xp > 0) this.sql.exec('UPDATE progress SET xp = xp + ? WHERE id = ?', step.xp, p.id)
        // each mission finished also counts toward their club's goal for the week
        this.clubs.missionsDone(p.id, step.finished.length, at)
      }
      // their hardest shot of the match may be the best their club has seen this week
      this.clubs.shot(p.id, cleanShooting(p.shooting).best, at)
      const was = this.sql.exec('SELECT total, recent FROM shooting WHERE id = ?', p.id).toArray()[0]
      const kept = keepShooting(parse(was?.total), parse(was?.recent), p.shooting)
      this.sql.exec('INSERT INTO shooting (id, total, recent, shots, grade) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET total = excluded.total, recent = excluded.recent, shots = excluded.shots, grade = excluded.grade', p.id, JSON.stringify(kept.total), JSON.stringify(kept.recent), kept.recentShots, kept.grade)
    }
    if (n % 100 === 0) {
      this.sql.exec('DELETE FROM matches WHERE n <= ?', n - KEEP_MATCHES)
      this.sql.exec('DELETE FROM seats WHERE n <= ?', n - KEEP_MATCHES)
      this.sql.exec('DELETE FROM weekly WHERE week < ?', week - 8)
      this.sql.exec('DELETE FROM missions WHERE day < ?', dayOf(at - 2 * 86_400_000))
      this.sql.exec('DELETE FROM pairs WHERE day < ?', new Date(at - 2 * 86_400_000).toISOString().slice(0, 10))
      this.sql.exec("DELETE FROM daily WHERE day < ? AND day NOT LIKE 'wk-%'", new Date(at - 60 * 86_400_000).toISOString().slice(0, 10))
      this.sql.exec("DELETE FROM daily WHERE day LIKE 'wk-%' AND at < ?", at - 60 * 86_400_000)
    }
  }
}
