import { CLUB_ID, MAX_MEMBERS, cleanClubName, cleanTag, clubPoints, goodColour, goodJoin, heir, mayAnswer, mayKick, mayRule, nameKey, newClubId, type ClubJoin, type ClubRole, type ClubRow } from '../shared/clubs'
import { rankOf } from '../shared/tiers'
import { publicName } from './core'

/** `key` is the name in small letters, so two clubs cannot differ by capitals alone. `room` is the code of the club's own private room, or empty. */
export const CLUB_TABLES = `
  CREATE TABLE IF NOT EXISTS clubs (id TEXT PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, tag TEXT NOT NULL UNIQUE, colour INTEGER NOT NULL, joining TEXT NOT NULL, owner TEXT NOT NULL, created INTEGER NOT NULL, room TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS club_members (id TEXT PRIMARY KEY, club TEXT NOT NULL, role TEXT NOT NULL, since INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS club_members_club ON club_members (club);
  CREATE TABLE IF NOT EXISTS club_names (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS club_requests (club TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (club, id));
`

const PLAYER = /^[0-9a-f]{16}$/
const ROOM = /^[A-HJ-NP-Z]{5}$/
/** the most people who may be waiting on one club's answer */
const MAX_REQUESTS = 50
/** how many clubs a list shows */
const LISTED = 50
const ROLE_ORDER: Record<ClubRole, number> = { owner: 0, officer: 1, member: 2 }

interface Club { id: string; name: string; tag: string; colour: number; joining: ClubJoin; owner: string; room: string }
interface Seat { club: string; id: string; role: ClubRole; since: number; name: string; points: number; placed: boolean }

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
    if (req.method === 'GET' && parts[0] === 'clubs' && parts.length === 1) return Response.json({ clubs: this.list(q.get('q') ?? '') })
    if (req.method === 'GET' && parts[0] === 'clubs' && parts.length === 2) {
      const club = this.view(parts[1])
      return club ? Response.json({ club }) : fail('no such club', 404)
    }
    const who = q.get('who') ?? ''
    if (parts[0] !== 'club' || parts.length !== 2 || !PLAYER.test(who)) return fail('not found', 404)
    if (req.method === 'GET' && parts[1] === 'of') return Response.json({ club: this.of(who) })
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

  private row(c: Club, seats: readonly Seat[]): ClubRow {
    return { id: c.id, name: c.name, tag: c.tag, colour: c.colour, join: c.joining, members: seats.length, points: clubPoints(seats) }
  }

  /** The best clubs by points; `find` narrows them to a name or tag holding it. */
  private list(find: string): ClubRow[] {
    const want = find.trim().toLowerCase().slice(0, 24), by = new Map<string, Seat[]>()
    for (const s of this.seats()) by.set(s.club, [...(by.get(s.club) ?? []), s])
    return (this.sql.exec('SELECT id, name, tag, colour, joining, owner, room FROM clubs').toArray() as unknown as Club[])
      .filter(c => !want || c.name.toLowerCase().includes(want) || c.tag.toLowerCase().includes(want))
      .map(c => this.row(c, by.get(c.id) ?? []))
      .sort((a, b) => b.points - a.points || b.members - a.members || (a.name < b.name ? -1 : 1))
      .slice(0, LISTED)
  }

  /** One club with its people, the owner first. `members` is the people here, not their number. */
  private view(id: string): (Omit<ClubRow, 'members'> & { members: { id: string; name: string; role: ClubRole; points: number; placed: boolean }[] }) | null {
    const c = this.club(id)
    if (!c) return null
    const seats = this.seats(c.id)
    const members = [...seats].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || b.points - a.points).map(s => ({ id: s.id, name: s.name, role: s.role, points: s.points, placed: s.placed }))
    return { ...this.row(c, seats), members }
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
  }

  /** Takes a player out of whatever club they are in. An owner hands the club on; the last one out takes the club with them. */
  private unseat(id: string): void {
    const seat = this.seatOf(id)
    if (!seat) return
    const next = seat.role === 'owner' ? heir(this.seats(seat.club), id) : null
    this.sql.exec('DELETE FROM club_members WHERE id = ?', id)
    // whoever has gone, by any way out, knows the club room's code: the next member to ask gets a new room
    this.sql.exec("UPDATE clubs SET room = '' WHERE id = ?", seat.club)
    if (seat.role !== 'owner') return
    if (next) {
      this.sql.exec("UPDATE club_members SET role = 'owner' WHERE id = ?", next)
      this.sql.exec('UPDATE clubs SET owner = ? WHERE id = ?', next, seat.club)
    } else {
      this.sql.exec('DELETE FROM clubs WHERE id = ?', seat.club)
      this.sql.exec('DELETE FROM club_requests WHERE club = ?', seat.club)
    }
  }

  /** A player is erased from the books: their seat and anything they were asking go too. The caller holds the transaction. */
  forget(id: string): void {
    this.unseat(id)
    this.sql.exec('DELETE FROM club_requests WHERE id = ?', id)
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
    if (c.joining === 'open') { this.seat(who, c, 'member'); return ok({ state: 'member' }) }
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
    return Response.json({ role, requests })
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
