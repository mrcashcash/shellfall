import { CHALLENGE_KEPT_MS, CLUB_ID, GOAL_REWARD, MAX_INVITES, MAX_MEMBERS, POSTS_KEPT, POSTS_SHOWN, POST_GAP_MS, WAR_SIZES, challengeProblem, cleanClubName, cleanPost, cleanTag, clubPoints, goalTarget, goodColour, goodJoin, heir, mayAnswer, mayChallenge, mayInvite, mayKick, mayRule, mayUnpost, nameKey, newClubId, recentMatches, warTime, type ClubChallenge, type ClubJoin, type ClubMatch, type ClubRole, type ClubRow, type ClubWar, type ClubWarRow } from '../shared/clubs'
import { weekKey } from '../shared/daily'
import { startXp } from '../shared/level'
import { rankOf } from '../shared/tiers'
import { publicName } from './core'

/**
 * `key` is the name in small letters, so two clubs cannot differ by capitals alone. `room` is the code of the club's own private room, or empty.
 * A post whose `by` is empty is an old one, from when erasing someone left their lines up. `club_goals.target` is the goal as it stood when a mission was last
 * counted, and `paid` says the week's reward has gone out. `club_paid` is who has had a week's reward, from whichever club.
 * `club_shots` is each player's hardest single shot of the week named, one row a player: it follows them into whatever club they are in.
 * `club_challenges` is one club (`a`) asking another (`b`) for a match: 'open' until answered, then 'agreed' until played, with the
 * code of its one room. Once played it is a row of `club_matches` and the challenge is gone; `winner` is empty for a draw.
 */
export const CLUB_TABLES = `
  CREATE TABLE IF NOT EXISTS clubs (id TEXT PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, tag TEXT NOT NULL UNIQUE, colour INTEGER NOT NULL, joining TEXT NOT NULL, owner TEXT NOT NULL, created INTEGER NOT NULL, room TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS club_members (id TEXT PRIMARY KEY, club TEXT NOT NULL, role TEXT NOT NULL, since INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS club_members_club ON club_members (club);
  CREATE TABLE IF NOT EXISTS club_names (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS club_requests (club TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (club, id));
  CREATE TABLE IF NOT EXISTS club_posts (n INTEGER PRIMARY KEY AUTOINCREMENT, club TEXT NOT NULL, by TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS club_posts_club ON club_posts (club, n);
  CREATE TABLE IF NOT EXISTS club_goals (club TEXT NOT NULL, week TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, target INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (club, week));
  CREATE TABLE IF NOT EXISTS club_paid (id TEXT NOT NULL, week TEXT NOT NULL, PRIMARY KEY (id, week));
  CREATE TABLE IF NOT EXISTS club_invites (club TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (club, id));
  CREATE TABLE IF NOT EXISTS club_shots (id TEXT PRIMARY KEY, week TEXT NOT NULL, dmg INTEGER NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS club_challenges (id TEXT PRIMARY KEY, a TEXT NOT NULL, b TEXT NOT NULL, size INTEGER NOT NULL, at INTEGER, state TEXT NOT NULL DEFAULT 'open', room TEXT NOT NULL DEFAULT '', made INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS club_matches (challenge TEXT PRIMARY KEY, a TEXT NOT NULL, b TEXT NOT NULL, winner TEXT NOT NULL, at INTEGER NOT NULL);
`

const PLAYER = /^[0-9a-f]{16}$/
const ROOM = /^[A-HJ-NP-Z]{5}$/
/** the most people who may be waiting on one club's answer */
const MAX_REQUESTS = 50
/** the most challenges that may wait on one club's answer */
const MAX_INCOMING = 20
/** how many clubs a list shows */
const LISTED = 50
const ROLE_ORDER: Record<ClubRole, number> = { owner: 0, officer: 1, member: 2 }

interface Club { id: string; name: string; tag: string; colour: number; joining: ClubJoin; owner: string; room: string }
interface Seat { club: string; id: string; role: ClubRole; since: number; name: string; points: number; placed: boolean }
export interface ClubGoal { week: string; done: number; target: number; reward: number; met: boolean }
/** a club as an invitation shows it to the one invited */
export interface ClubInvite { id: string; name: string; tag: string; colour: number }
/** the hardest single shot of the week by someone in the club */
export interface ClubBest { name: string; dmg: number; at: number }

/** what was stored as JSON, or null if it does not read */
const parse = (raw: unknown): unknown => { try { return JSON.parse(raw as string) } catch { return null } }
const fail = (error: string, status: number) => Response.json({ error }, { status })
const ok = (more: object = {}) => Response.json({ ok: true, ...more })

/**
 * The clubs, kept in the record books' own storage because a club's points come from its members' ranks, which are there.
 * The Worker has already worked out who is asking: `who` in an address here is a checked player id, never something a browser sent.
 */
export class ClubBook {
  /** `atomic` runs a change whole or not at all */
  constructor(private sql: SqlStorage, private atomic: <T>(fn: () => T) => T) {}

  async handle(req: Request, url: URL): Promise<Response> {
    const parts = url.pathname.split('/').filter(Boolean), q = url.searchParams
    if (req.method === 'GET' && parts[0] === 'clubs' && parts.length === 1) return Response.json({ clubs: this.list(q.get('q') ?? '', q.get('sort') === 'wins') })
    if (req.method === 'GET' && parts[0] === 'clubs' && parts.length === 2) {
      const club = this.view(parts[1])
      return club ? Response.json({ club }) : fail('no such club', 404)
    }
    // the operator's own: nobody is asking as a player, and the Worker's public club routes cannot spell this path
    if (req.method === 'POST' && parts[0] === 'club' && parts[1] === 'admin' && parts.length === 3) {
      const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>
      return this.atomic(() => this.admin(parts[2], body))
    }
    const who = q.get('who') ?? ''
    if (parts[0] !== 'club' || parts.length !== 2 || !PLAYER.test(who)) return fail('not found', 404)
    if (req.method === 'GET' && parts[1] === 'of') return Response.json({ club: this.of(who), invites: this.invitesOf(who) })
    if (req.method !== 'POST') return fail('not found', 404)
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>
    return this.atomic(() => this.act(parts[1], who, q.get('club') ?? '', body))
  }

  private act(op: string, who: string, id: string, body: Record<string, unknown>): Response {
    if (op === 'create') return this.create(who, body)
    const club = this.club(id)
    if (!club) return fail('no such club', 404)
    const target = typeof body.target === 'string' && PLAYER.test(body.target) ? body.target : ''
    switch (op) {
      case 'join': this.named(who, body.as); return this.join(who, club)
      case 'leave': return this.leave(who, club)
      case 'answer': return this.answer(who, club, target, body.accept === true)
      case 'kick': return this.kick(who, club, target)
      case 'role': return this.role(who, club, target, body.role)
      case 'settings': return this.settings(who, club, body)
      case 'mine': return this.mine(who, club)
      case 'room': return this.room(who, club, body)
      case 'board': return this.board(who, club)
      case 'post': return this.post(who, club, body.text)
      case 'unpost': return this.unpost(who, club, body.post)
      case 'invite': return this.invite(who, club, target)
      case 'uninvite': return this.uninvite(who, club, target)
      case 'refuse': this.sql.exec('DELETE FROM club_invites WHERE club = ? AND id = ?', club.id, who); return ok()
      case 'challenge': return this.challenge(who, club, body)
      case 'challenges': return this.challenges(who, club)
      case 'chanswer': return this.answerChallenge(who, club, body.challenge, body.accept === true)
      case 'chwithdraw': return this.withdraw(who, club, body.challenge)
      case 'war': return this.war(who, club, body)
      default: return fail('not found', 404)
    }
  }

  // ---------- reading ----------

  private club(id: string): Club | null {
    if (!CLUB_ID.test(id)) return null
    return (this.sql.exec('SELECT id, name, tag, colour, joining, owner, room FROM clubs WHERE id = ?', id).toArray()[0] as unknown as Club | undefined) ?? null
  }

  /** The members of one club, or of every club, longest-standing first, each with the name and rank the books hold for them. */
  private seats(club = ''): Seat[] {
    return this.sql.exec("SELECT m.club, m.id, m.role, m.since, COALESCE(p.name, n.name) AS name, p.rating, p.rd, p.ranked, p.tier FROM club_members m LEFT JOIN players p ON p.id = m.id LEFT JOIN club_names n ON n.id = m.id WHERE ? = '' OR m.club = ? ORDER BY m.since, m.id", club, club).toArray().map(r => {
      // someone who has not finished a match yet has no page in the books: no name to show and no rank
      const rank = r.rating === null ? null : rankOf({ r: r.rating as number, rd: r.rd as number }, r.ranked as number, r.tier as string)
      return { club: r.club as string, id: r.id as string, role: r.role as ClubRole, since: r.since as number, name: publicName(typeof r.name === 'string' && r.name ? r.name : 'A player'), points: rank?.points ?? 0, placed: !!rank?.placed }
    })
  }

  private row(c: Club, seats: readonly Seat[], tally = this.tally()): ClubRow {
    return { id: c.id, name: c.name, tag: c.tag, colour: c.colour, join: c.joining, members: seats.length, points: clubPoints(seats), wins: tally.get(c.id)?.wins ?? 0, losses: tally.get(c.id)?.losses ?? 0 }
  }

  /** How many club matches each club has won and lost. A draw is neither. */
  private tally(): Map<string, { wins: number; losses: number }> {
    const out = new Map<string, { wins: number; losses: number }>()
    const of = (id: string) => out.get(id) ?? out.set(id, { wins: 0, losses: 0 }).get(id)!
    for (const r of this.sql.exec("SELECT a, b, winner FROM club_matches WHERE winner <> ''").toArray()) {
      of(r.winner as string).wins++
      of((r.winner === r.a ? r.b : r.a) as string).losses++
    }
    return out
  }

  /** The best clubs by points, or with `byWins` by club matches won; `find` narrows them to a name or tag holding it. */
  private list(find: string, byWins = false): ClubRow[] {
    const want = find.trim().toLowerCase().slice(0, 24), by = new Map<string, Seat[]>(), tally = this.tally()
    for (const s of this.seats()) by.set(s.club, [...(by.get(s.club) ?? []), s])
    return (this.sql.exec('SELECT id, name, tag, colour, joining, owner, room FROM clubs').toArray() as unknown as Club[])
      .filter(c => !want || c.name.toLowerCase().includes(want) || c.tag.toLowerCase().includes(want))
      .map(c => this.row(c, by.get(c.id) ?? [], tally))
      .sort((a, b) => (byWins ? b.wins - a.wins || a.losses - b.losses : 0) || b.points - a.points || b.members - a.members || (a.name < b.name ? -1 : 1))
      .slice(0, LISTED)
  }

  /** One club with its people, the owner first. `members` is the people here, not their number. */
  private view(id: string): (Omit<ClubRow, 'members'> & { members: { id: string; name: string; role: ClubRole; points: number; placed: boolean }[]; goal: ClubGoal; recent: ClubMatch[]; best: ClubBest | null; matches: ClubWarRow[] }) | null {
    const c = this.club(id)
    if (!c) return null
    const seats = this.seats(c.id)
    const members = [...seats].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || b.points - a.points).map(s => ({ id: s.id, name: s.name, role: s.role, points: s.points, placed: s.placed }))
    return { ...this.row(c, seats), members, goal: this.goal(c, seats.length), recent: this.recent(c), best: this.best(c), matches: this.wars(c) }
  }

  /** The newest matches the club played against other clubs. A club that has since gone is shown with no name. */
  private wars(c: Club): ClubWarRow[] {
    return this.sql.exec('SELECT m.at, m.winner, o.id, o.name, o.tag, o.colour FROM club_matches m LEFT JOIN clubs o ON o.id = CASE WHEN m.a = ? THEN m.b ELSE m.a END WHERE m.a = ? OR m.b = ? ORDER BY m.at DESC LIMIT 10', c.id, c.id, c.id).toArray()
      .map(r => ({ at: r.at as number, against: { id: (r.id as string | null) ?? '', name: (r.name as string | null) ?? '', tag: (r.tag as string | null) ?? '', colour: (r.colour as number | null) ?? 0 }, won: r.winner === '' ? null : r.winner === c.id }))
  }

  /** The newest matches anyone now in the club played, the range left out. A few more are read than are shown, for those the rules pass over. */
  private recent(c: Club): ClubMatch[] {
    const members = this.sql.exec('SELECT id FROM club_members WHERE club = ?', c.id).toArray().map(r => r.id as string)
    const rows = this.sql.exec("SELECT DISTINCT m.n, m.at, m.mode, m.players FROM club_members cm JOIN seats s ON s.id = cm.id JOIN matches m ON m.n = s.n WHERE cm.club = ? AND m.mode <> 'range' ORDER BY m.n DESC LIMIT 20", c.id).toArray()
      .map(r => ({ at: r.at as number, mode: r.mode as string, players: parse(r.players) }))
    // strangers read this: every name goes through the filter public lists use
    return recentMatches(rows, members).map(m => ({ ...m, players: m.players.map(p => ({ ...p, name: publicName(p.name) })) }))
  }

  /** The hardest single shot this week by someone now in the club, the earlier of two alike. */
  private best(c: Club): ClubBest | null {
    const r = this.sql.exec('SELECT s.dmg, s.at, COALESCE(p.name, n.name) AS name FROM club_shots s JOIN club_members m ON m.id = s.id LEFT JOIN players p ON p.id = s.id LEFT JOIN club_names n ON n.id = s.id WHERE m.club = ? AND s.week = ? ORDER BY s.dmg DESC, s.at LIMIT 1', c.id, weekKey(Date.now())).toArray()[0]
    return r ? { name: publicName(typeof r.name === 'string' && r.name ? r.name : 'A player'), dmg: r.dmg as number, at: r.at as number } : null
  }

  /** A player's hardest single shot in a match just counted: kept if it beats their best of that week. The caller holds the transaction. */
  shot(id: string, dmg: number, at: number): void {
    if (!(dmg > 0)) return
    this.sql.exec('INSERT INTO club_shots (id, week, dmg, at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET week = excluded.week, dmg = excluded.dmg, at = excluded.at WHERE excluded.week > club_shots.week OR (excluded.week = club_shots.week AND excluded.dmg > club_shots.dmg)', id, weekKey(at), Math.round(dmg), at)
  }

  /** How far the club is with this week's goal. Until a mission has been counted this week the goal is what its size makes it now. */
  private goal(c: Club, size: number): ClubGoal {
    const week = weekKey(Date.now()), row = this.sql.exec('SELECT done, target, paid FROM club_goals WHERE club = ? AND week = ?', c.id, week).toArray()[0]
    return { week, done: (row?.done as number | undefined) ?? 0, target: (row?.target as number | undefined) ?? goalTarget(size), reward: GOAL_REWARD, met: !!row?.paid }
  }

  /** The clubs that have invited a player and are still there to join. */
  invitesOf(id: string): ClubInvite[] {
    return this.sql.exec('SELECT c.id, c.name, c.tag, c.colour FROM club_invites i JOIN clubs c ON c.id = i.club WHERE i.id = ? ORDER BY i.at DESC LIMIT ?', id, MAX_INVITES).toArray() as unknown as ClubInvite[]
  }

  /** Where a player stands: the club they are in and their role there. */
  private seatOf(id: string): { club: string; role: ClubRole } | null {
    return (this.sql.exec('SELECT club, role FROM club_members WHERE id = ?', id).toArray()[0] as unknown as { club: string; role: ClubRole } | undefined) ?? null
  }

  /** A player's role in this club, or null if they are not in it. */
  private roleIn(id: string, c: Club): ClubRole | null {
    const seat = id ? this.seatOf(id) : null
    return seat && seat.club === c.id ? seat.role : null
  }

  /** The club a player is in, as their own page and the badge by their seat show it. */
  of(id: string): { id: string; name: string; tag: string; colour: number; role: ClubRole } | null {
    const seat = this.seatOf(id), c = seat ? this.club(seat.club) : null
    return seat && c ? { id: c.id, name: c.name, tag: c.tag, colour: c.colour, role: seat.role } : null
  }

  private size(c: Club): number {
    return this.sql.exec('SELECT COUNT(*) AS n FROM club_members WHERE club = ?', c.id).one().n as number
  }

  // ---------- changing ----------

  /** Seats a player in a club. Whatever they were asking elsewhere is dropped: they can be in one club only. */
  private seat(id: string, c: Club, role: ClubRole): void {
    this.sql.exec('INSERT INTO club_members (id, club, role, since) VALUES (?, ?, ?, ?)', id, c.id, role, Date.now())
    this.sql.exec('DELETE FROM club_requests WHERE id = ?', id)
    this.sql.exec('DELETE FROM club_invites WHERE id = ?', id)
  }

  /** A club goes, with everything that was its own. Its members are free to join another. */
  private drop(club: string): void {
    for (const table of ['club_members', 'club_requests', 'club_invites', 'club_posts', 'club_goals']) this.sql.exec(`DELETE FROM ${table} WHERE club = ?`, club)
    // a challenge needs both clubs: every one this club sent or was sent goes with it
    this.sql.exec('DELETE FROM club_challenges WHERE a = ? OR b = ?', club, club)
    this.sql.exec('DELETE FROM clubs WHERE id = ?', club)
    // a match it played stays in the other club's record, until that one is gone too
    this.sql.exec('DELETE FROM club_matches WHERE a NOT IN (SELECT id FROM clubs) AND b NOT IN (SELECT id FROM clubs)')
  }

  /** Takes a player out of whatever club they are in. An owner hands the club on; the last one out takes the club with them. */
  private unseat(id: string): void {
    const seat = this.seatOf(id)
    if (!seat) return
    const next = seat.role === 'owner' ? heir(this.seats(seat.club), id) : null
    this.sql.exec('DELETE FROM club_members WHERE id = ?', id)
    // whoever has gone, by any way out, knows the club room's code: the next member to ask gets a new room
    this.sql.exec("UPDATE clubs SET room = '' WHERE id = ?", seat.club)
    // and the code of every match their club has agreed: those get a new room too
    this.sql.exec("UPDATE club_challenges SET room = '' WHERE state = 'agreed' AND (a = ? OR b = ?)", seat.club, seat.club)
    if (seat.role !== 'owner') return
    if (next) {
      this.sql.exec("UPDATE club_members SET role = 'owner' WHERE id = ?", next)
      this.sql.exec('UPDATE clubs SET owner = ? WHERE id = ?', next, seat.club)
    } else this.drop(seat.club)
  }

  /** A player is erased from the books: their seat and anything they were asking or were asked go too. The caller holds the transaction. */
  forget(id: string): void {
    this.unseat(id)
    this.sql.exec('DELETE FROM club_requests WHERE id = ?', id)
    this.sql.exec('DELETE FROM club_invites WHERE id = ?', id)
    this.sql.exec('DELETE FROM club_paid WHERE id = ?', id)
    this.sql.exec('DELETE FROM club_shots WHERE id = ?', id)
    // what they wrote on a board goes too: a line may say who they are
    this.sql.exec('DELETE FROM club_posts WHERE by = ?', id)
    this.sql.exec('DELETE FROM club_names WHERE id = ?', id)
  }

  /** The name someone goes by when they start or join a club: shown until the books hold one for them from a finished match. */
  private named(who: string, as: unknown): void {
    const name = typeof as === 'string' ? as.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16) : ''
    if (name) this.sql.exec('INSERT INTO club_names (id, name) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name', who, name)
  }

  private create(who: string, body: Record<string, unknown>): Response {
    const name = cleanClubName(body.name), tag = cleanTag(body.tag)
    if (!name) return fail('a name is 3 to 24 characters', 400)
    if (!tag) return fail('a tag is 2 to 4 letters or digits', 400)
    if (!goodColour(body.colour) || !goodJoin(body.join)) return fail('bad request', 400)
    // strangers see both on public lists: the filter that reads players' names reads these
    if (publicName(name) !== name || publicName(tag) !== tag) return fail('that name is not allowed', 400)
    if (this.seatOf(who)) return fail('already in a club', 409)
    if (this.sql.exec('SELECT 1 FROM clubs WHERE key = ?', nameKey(name)).toArray().length) return fail('that name is taken', 409)
    if (this.sql.exec('SELECT 1 FROM clubs WHERE tag = ?', tag).toArray().length) return fail('that tag is taken', 409)
    const c: Club = { id: newClubId(), name, tag, colour: body.colour, joining: body.join, owner: who, room: '' }
    this.sql.exec('INSERT INTO clubs (id, name, key, tag, colour, joining, owner, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', c.id, name, nameKey(name), tag, c.colour, c.joining, who, Date.now())
    this.seat(who, c, 'owner')
    this.named(who, body.as)
    return Response.json({ club: this.row(c, this.seats(c.id)) })
  }

  private join(who: string, c: Club): Response {
    if (this.seatOf(who)) return fail('already in a club', 409)
    if (this.size(c) >= MAX_MEMBERS) return fail('that club is full', 409)
    // someone the club invited walks in whatever its rule; seating them uses the invitation up
    const invited = this.sql.exec('SELECT 1 FROM club_invites WHERE club = ? AND id = ?', c.id, who).toArray().length > 0
    if (invited || c.joining === 'open') { this.seat(who, c, 'member'); return ok({ state: 'member' }) }
    const asking = this.sql.exec('SELECT id FROM club_requests WHERE club = ?', c.id).toArray()
    if (!asking.some(r => r.id === who) && asking.length >= MAX_REQUESTS) return fail('too many are asking, try later', 409)
    this.sql.exec('INSERT OR IGNORE INTO club_requests (club, id, at) VALUES (?, ?, ?)', c.id, who, Date.now())
    return ok({ state: 'asked' })
  }

  private leave(who: string, c: Club): Response {
    if (!this.roleIn(who, c)) return fail('not a member', 403)
    this.unseat(who)
    return ok()
  }

  private answer(who: string, c: Club, target: string, accept: boolean): Response {
    const mine = this.roleIn(who, c)
    if (!mine || !mayAnswer(mine)) return fail('not allowed', 403)
    if (!target || !this.sql.exec('SELECT 1 FROM club_requests WHERE club = ? AND id = ?', c.id, target).toArray().length) return fail('no such request', 404)
    // a full club keeps the request, to be answered when there is room
    if (accept && !this.seatOf(target) && this.size(c) >= MAX_MEMBERS) return fail('the club is full', 409)
    this.sql.exec('DELETE FROM club_requests WHERE club = ? AND id = ?', c.id, target)
    if (!accept) return ok()
    if (this.seatOf(target)) return fail('already in a club', 409)
    this.seat(target, c, 'member')
    return ok()
  }

  private kick(who: string, c: Club, target: string): Response {
    const mine = this.roleIn(who, c), theirs = this.roleIn(target, c)
    if (!mine) return fail('not allowed', 403)
    if (!theirs) return fail('not a member', 404)
    if (!mayKick(mine, theirs)) return fail('not allowed', 403)
    this.unseat(target)
    return ok()
  }

  private role(who: string, c: Club, target: string, role: unknown): Response {
    const mine = this.roleIn(who, c), theirs = this.roleIn(target, c)
    if (!mine || !mayRule(mine)) return fail('not allowed', 403)
    if (role !== 'officer' && role !== 'member') return fail('bad request', 400)
    if (!theirs) return fail('not a member', 404)
    // the owner's own role changes only by leaving
    if (theirs === 'owner') return fail('bad request', 400)
    this.sql.exec('UPDATE club_members SET role = ? WHERE id = ?', role, target)
    return ok()
  }

  private settings(who: string, c: Club, body: Record<string, unknown>): Response {
    const mine = this.roleIn(who, c)
    if (!mine || !mayRule(mine)) return fail('not allowed', 403)
    if ((body.join !== undefined && !goodJoin(body.join)) || (body.colour !== undefined && !goodColour(body.colour))) return fail('bad request', 400)
    const next: Club = { ...c, joining: goodJoin(body.join) ? body.join : c.joining, colour: goodColour(body.colour) ? body.colour : c.colour }
    this.sql.exec('UPDATE clubs SET joining = ?, colour = ? WHERE id = ?', next.joining, next.colour, c.id)
    return Response.json({ club: this.row(next, this.seats(c.id)) })
  }

  /** A member's own view: their role, and for those who answer them, who is asking to join. */
  private mine(who: string, c: Club): Response {
    const role = this.roleIn(who, c)
    if (!role) return fail('not a member', 403)
    const requests = !mayAnswer(role) ? [] : this.sql.exec('SELECT r.id, COALESCE(p.name, n.name) AS name FROM club_requests r LEFT JOIN players p ON p.id = r.id LEFT JOIN club_names n ON n.id = r.id WHERE r.club = ? ORDER BY r.at', c.id).toArray()
      .map(r => ({ id: r.id as string, name: publicName(typeof r.name === 'string' && r.name ? r.name : 'A player') }))
    const invites = !mayInvite(role) ? [] : this.sql.exec('SELECT i.id, COALESCE(p.name, n.name) AS name FROM club_invites i LEFT JOIN players p ON p.id = i.id LEFT JOIN club_names n ON n.id = i.id WHERE i.club = ? ORDER BY i.at', c.id).toArray()
      .map(r => ({ id: r.id as string, name: publicName(typeof r.name === 'string' && r.name ? r.name : 'A player') }))
    return Response.json({ role, requests, invites })
  }

  // ---------- invitations ----------

  private invite(who: string, c: Club, target: string): Response {
    const mine = this.roleIn(who, c)
    if (!mine || !mayInvite(mine)) return fail('not allowed', 403)
    // only someone the books know: an id made up by a browser is nobody to invite
    if (!target || !this.sql.exec('SELECT 1 FROM players WHERE id = ?', target).toArray().length) return fail('no such player', 404)
    if (this.seatOf(target)) return fail('already in a club', 409)
    const waiting = this.sql.exec('SELECT id FROM club_invites WHERE club = ?', c.id).toArray()
    if (!waiting.some(r => r.id === target) && waiting.length >= MAX_INVITES) return fail('too many invitations are waiting', 409)
    // nor may many clubs between them fill one player's page
    if ((this.sql.exec('SELECT COUNT(*) AS n FROM club_invites WHERE id = ? AND club <> ?', target, c.id).one().n as number) >= MAX_INVITES) return fail('that player has too many invitations', 409)
    this.sql.exec('INSERT OR IGNORE INTO club_invites (club, id, at) VALUES (?, ?, ?)', c.id, target, Date.now())
    return ok()
  }

  private uninvite(who: string, c: Club, target: string): Response {
    const mine = this.roleIn(who, c)
    if (!mine || !mayInvite(mine)) return fail('not allowed', 403)
    this.sql.exec('DELETE FROM club_invites WHERE club = ? AND id = ?', c.id, target)
    return ok()
  }

  // ---------- club matches ----------

  /** One challenge that is this club's to act on: sent by it or sent to it as `side` says, and still in `state`. */
  private challengeOf(id: unknown, c: Club, side: 'a' | 'b' | 'either', state: 'open' | 'agreed'): { id: string; a: string; b: string; size: number; room: string } | null {
    if (typeof id !== 'string' || !CLUB_ID.test(id)) return null
    const h = this.sql.exec('SELECT id, a, b, size, room FROM club_challenges WHERE id = ? AND state = ?', id, state).toArray()[0] as unknown as { id: string; a: string; b: string; size: number; room: string } | undefined
    return h && ((side !== 'b' && h.a === c.id) || (side !== 'a' && h.b === c.id)) ? h : null
  }

  private challenge(who: string, c: Club, body: Record<string, unknown>): Response {
    const mine = this.roleIn(who, c), now = Date.now()
    if (!mine || !mayChallenge(mine)) return fail('not allowed', 403)
    const to = this.club(typeof body.to === 'string' ? body.to : ''), at = warTime(body.at, now)
    if (!to) return fail('no such club', 404)
    if (at === undefined) return fail('bad request', 400)
    // one nobody answered or played in a month no longer stands in the way of another; one with a day set is given the month from that day
    this.sql.exec('DELETE FROM club_challenges WHERE made < ? AND (at IS NULL OR at < ?)', now - CHALLENGE_KEPT_MS, now - CHALLENGE_KEPT_MS)
    const sent = this.sql.exec("SELECT COUNT(*) AS n FROM club_challenges WHERE a = ? AND state = 'open'", c.id).one().n as number
    const between = this.sql.exec('SELECT 1 FROM club_challenges WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)', c.id, to.id, to.id, c.id).toArray().length > 0
    const problem = challengeProblem(c.id, to.id, body.size, sent, between)
    // asking for what cannot be is a bad request; asking for one too many is a clash with what already stands
    if (problem) return fail(problem, c.id !== to.id && WAR_SIZES.includes(body.size as number) ? 409 : 400)
    // every club may send one: a club's officers are not to find an endless list
    if ((this.sql.exec("SELECT COUNT(*) AS n FROM club_challenges WHERE b = ? AND state = 'open'", to.id).one().n as number) >= MAX_INCOMING) return fail('that club has too many challenges waiting', 409)
    this.sql.exec("INSERT INTO club_challenges (id, a, b, size, at, state, made) VALUES (?, ?, ?, ?, ?, 'open', ?)", newClubId(), c.id, to.id, body.size as number, at, now)
    return ok()
  }

  /** A member's view of their club's challenges: those waiting on it, those it waits on, and the matches agreed and not yet played. */
  private challenges(who: string, c: Club): Response {
    if (!this.roleIn(who, c)) return fail('not a member', 403)
    const incoming: ClubChallenge[] = [], outgoing: ClubChallenge[] = [], agreed: ClubChallenge[] = []
    for (const r of this.sql.exec('SELECT h.id, h.a, h.size, h.at, h.state, h.room, o.id AS other, o.name, o.tag, o.colour FROM club_challenges h JOIN clubs o ON o.id = CASE WHEN h.a = ? THEN h.b ELSE h.a END WHERE h.a = ? OR h.b = ? ORDER BY h.made DESC', c.id, c.id, c.id).toArray()) {
      const ch: ClubChallenge = { id: r.id as string, against: { id: r.other as string, name: r.name as string, tag: r.tag as string, colour: r.colour as number }, size: r.size as number, at: (r.at as number | null) ?? null, ...(r.state === 'agreed' && r.room ? { code: r.room as string } : {}) }
      ;(r.state === 'agreed' ? agreed : r.a === c.id ? outgoing : incoming).push(ch)
    }
    return Response.json({ incoming, outgoing, agreed })
  }

  /** The challenged club says yes, and the match is agreed, or no, and the challenge is gone. */
  private answerChallenge(who: string, c: Club, id: unknown, accept: boolean): Response {
    const mine = this.roleIn(who, c)
    if (!mine || !mayChallenge(mine)) return fail('not allowed', 403)
    const h = this.challengeOf(id, c, 'b', 'open')
    if (!h) return fail('no such challenge', 404)
    if (accept) this.sql.exec("UPDATE club_challenges SET state = 'agreed' WHERE id = ?", h.id)
    else this.sql.exec('DELETE FROM club_challenges WHERE id = ?', h.id)
    return ok()
  }

  /** The club that sent a challenge takes it back while it is unanswered. An agreed match either club may call off: otherwise one that cannot be played would stand between the two for a month. */
  private withdraw(who: string, c: Club, id: unknown): Response {
    const mine = this.roleIn(who, c)
    if (!mine || !mayChallenge(mine)) return fail('not allowed', 403)
    const h = this.challengeOf(id, c, 'a', 'open') ?? this.challengeOf(id, c, 'either', 'agreed')
    if (!h) return fail('no such challenge', 404)
    this.sql.exec('DELETE FROM club_challenges WHERE id = ?', h.id)
    return ok()
  }

  /**
   * The one room of an agreed match, for members of either club, with what a new room is to be told. As with the club's
   * own room the Worker checks that it still stands, makes one when it does not and sends it as `set` with the code it
   * was told (`was`): the first to do so wins, and everyone is told that one.
   */
  private war(who: string, c: Club, body: Record<string, unknown>): Response {
    if (!this.roleIn(who, c)) return fail('not a member', 403)
    const h = this.challengeOf(body.challenge, c, 'either', 'agreed'), a = h && this.club(h.a), b = h && this.club(h.b)
    if (!h || !a || !b) return fail('no such match', 404)
    if (typeof body.set === 'string' && ROOM.test(body.set)) this.sql.exec('UPDATE club_challenges SET room = ? WHERE id = ? AND room = ?', body.set, h.id, typeof body.was === 'string' ? body.was : '')
    const war: ClubWar = { id: h.id, size: h.size, a: { id: a.id, tag: a.tag, colour: a.colour }, b: { id: b.id, tag: b.tag, colour: b.colour } }
    return Response.json({ code: this.challengeOf(h.id, c, 'either', 'agreed')?.room ?? '', war })
  }

  /**
   * A room says its club match is over. It is counted once, and only if the books still hold that match as agreed: the
   * two clubs are the books' own, and of what the room says only the winner is taken. The caller holds the transaction.
   */
  warDone(raw: unknown, at: number): void {
    const r = (raw ?? {}) as Record<string, unknown>
    if (typeof r.id !== 'string' || !CLUB_ID.test(r.id)) return
    const h = this.sql.exec("SELECT a, b FROM club_challenges WHERE id = ? AND state = 'agreed'", r.id).toArray()[0]
    if (!h) return
    this.sql.exec('INSERT OR IGNORE INTO club_matches (challenge, a, b, winner, at) VALUES (?, ?, ?, ?, ?)', r.id, h.a, h.b, r.winner === h.a || r.winner === h.b ? r.winner : '', at)
    this.sql.exec('DELETE FROM club_challenges WHERE id = ?', r.id)
  }

  // ---------- the message board ----------

  /** The board's newest lines, for members. A line keeps its writer's name while the books hold one, and their role while they are still in the club. */
  private board(who: string, c: Club): Response {
    if (!this.roleIn(who, c)) return fail('not a member', 403)
    const posts = this.sql.exec('SELECT b.n, b.by, b.text, b.at, COALESCE(p.name, n.name) AS name, m.role FROM club_posts b LEFT JOIN players p ON p.id = b.by LEFT JOIN club_names n ON n.id = b.by LEFT JOIN club_members m ON m.id = b.by AND m.club = b.club WHERE b.club = ? ORDER BY b.n DESC LIMIT ?', c.id, POSTS_SHOWN).toArray()
      .map(r => ({ id: r.n as number, by: publicName(typeof r.name === 'string' && r.name ? r.name : 'A player'), role: (r.role as ClubRole | null) ?? '', mine: r.by === who, text: r.text as string, at: r.at as number }))
    return Response.json({ posts })
  }

  private post(who: string, c: Club, raw: unknown): Response {
    if (!this.roleIn(who, c)) return fail('not a member', 403)
    const text = cleanPost(raw), now = Date.now()
    if (!text) return fail('a message is 1 to 200 characters', 400)
    if (this.sql.exec('SELECT 1 FROM club_posts WHERE club = ? AND by = ? AND at > ?', c.id, who, now - POST_GAP_MS).toArray().length) return fail('too fast, wait a moment', 429)
    this.sql.exec('INSERT INTO club_posts (club, by, text, at) VALUES (?, ?, ?, ?)', c.id, who, text, now)
    this.sql.exec('DELETE FROM club_posts WHERE club = ? AND n <= (SELECT n FROM club_posts WHERE club = ? ORDER BY n DESC LIMIT 1 OFFSET ?)', c.id, c.id, POSTS_KEPT)
    return ok()
  }

  private unpost(who: string, c: Club, n: unknown): Response {
    const mine = this.roleIn(who, c)
    if (!mine) return fail('not a member', 403)
    const post = typeof n === 'number' && Number.isInteger(n) ? this.sql.exec('SELECT by FROM club_posts WHERE club = ? AND n = ?', c.id, n).toArray()[0] : undefined
    if (!post) return fail('no such message', 404)
    if (!mayUnpost(mine, post.by === who)) return fail('not allowed', 403)
    this.sql.exec('DELETE FROM club_posts WHERE club = ? AND n = ?', c.id, n)
    return ok()
  }

  // ---------- the weekly goal ----------

  /**
   * A member finished `n` of the day's missions: they count toward their club's goal for the week. The first time the
   * count reaches the goal every member of that moment is given the reward, unless another club already paid them this
   * week. The caller holds the transaction.
   */
  missionsDone(id: string, n: number, at: number): void {
    const seat = n > 0 ? this.seatOf(id) : null
    if (!seat) return
    const week = weekKey(at), members = this.sql.exec('SELECT id FROM club_members WHERE club = ?', seat.club).toArray().map(r => r.id as string)
    // weeks gone by are of no more use
    this.sql.exec('DELETE FROM club_goals WHERE week < ?', week)
    this.sql.exec('DELETE FROM club_paid WHERE week < ?', week)
    // the goal follows the club's size until it is met, and then stands
    this.sql.exec('INSERT INTO club_goals (club, week, done, target) VALUES (?, ?, ?, ?) ON CONFLICT (club, week) DO UPDATE SET done = done + excluded.done, target = CASE WHEN paid = 1 THEN target ELSE excluded.target END', seat.club, week, n, goalTarget(members.length))
    const goal = this.sql.exec('SELECT done, target, paid FROM club_goals WHERE club = ? AND week = ?', seat.club, week).one()
    if (goal.paid || (goal.done as number) < (goal.target as number)) return
    this.sql.exec('UPDATE club_goals SET paid = 1 WHERE club = ? AND week = ?', seat.club, week)
    for (const m of members) {
      if (this.sql.exec('SELECT 1 FROM club_paid WHERE id = ? AND week = ?', m, week).toArray().length) continue
      this.sql.exec('INSERT INTO club_paid (id, week) VALUES (?, ?)', m, week)
      // someone whose experience was never written down starts from what their record is worth, as the books reckon it elsewhere
      const was = this.sql.exec('SELECT played, won FROM players WHERE id = ?', m).toArray()[0]
      this.sql.exec('INSERT INTO progress (id, xp) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET xp = xp + ?', m, startXp((was?.played as number | undefined) ?? 0, (was?.won as number | undefined) ?? 0) + GOAL_REWARD, GOAL_REWARD)
    }
  }

  // ---------- the operator ----------

  /** What the operator may do to any club: rename it, close it, or take someone out of it. */
  private admin(op: string, body: Record<string, unknown>): Response {
    const c = this.club(typeof body.club === 'string' ? body.club : '')
    if (!c) return fail('no such club', 404)
    if (op === 'disband') { this.drop(c.id); return ok() }
    if (op === 'remove') {
      if (typeof body.target !== 'string' || !this.roleIn(body.target, c)) return fail('not a member', 404)
      this.unseat(body.target)
      return ok()
    }
    if (op !== 'rename') return fail('not found', 404)
    // the same checks a new club's name and tag get; one left out stays as it is
    const name = body.name === undefined ? c.name : cleanClubName(body.name), tag = body.tag === undefined ? c.tag : cleanTag(body.tag)
    if (!name) return fail('a name is 3 to 24 characters', 400)
    if (!tag) return fail('a tag is 2 to 4 letters or digits', 400)
    if (publicName(name) !== name || publicName(tag) !== tag) return fail('that name is not allowed', 400)
    if (this.sql.exec('SELECT 1 FROM clubs WHERE key = ? AND id <> ?', nameKey(name), c.id).toArray().length) return fail('that name is taken', 409)
    if (this.sql.exec('SELECT 1 FROM clubs WHERE tag = ? AND id <> ?', tag, c.id).toArray().length) return fail('that tag is taken', 409)
    this.sql.exec('UPDATE clubs SET name = ?, key = ?, tag = ? WHERE id = ?', name, nameKey(name), tag, c.id)
    return Response.json({ club: this.row({ ...c, name, tag }, this.seats(c.id)) })
  }

  /**
   * The code of the club's private room, for members. The Worker checks that the room still stands and, when it does not,
   * makes one and sends it as `set` with the code it was told (`was`): the first to do so wins, and everyone is told that one.
   */
  private room(who: string, c: Club, body: Record<string, unknown>): Response {
    if (!this.roleIn(who, c)) return fail('not a member', 403)
    if (typeof body.set === 'string' && ROOM.test(body.set)) this.sql.exec('UPDATE clubs SET room = ? WHERE id = ? AND room = ?', body.set, c.id, typeof body.was === 'string' ? body.was : '')
    return Response.json({ code: this.club(c.id)?.room ?? '' })
  }
}
