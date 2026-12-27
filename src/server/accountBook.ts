import { editBalance } from '../shared/balance'
import { ADMIN_PASSWORD_MIN, CASH_CHOICES, DEFAULT_SETTINGS, MAX_BANK, PRICE_PCT, PASSWORD_MAX, PASSWORD_MIN, SESSION_MS, USERNAME, cleanProgress, isRole, type AccountView, type Progress, type Refusal, type ReportIn, type Role, type Settings, type Status } from '../shared/account'

/** One account as it is stored. `key` is the username in lower case: what it is looked up by. */
export interface Account {
  id: string; username: string; key: string; role: Role; bank: number; disabled: boolean; created: number; lastLogin: number; savedAt: number
  /** the password, never kept: only a slow salted hash of it. An empty hash is a password nobody can give */
  salt: string; hash: string
  /**
   * The matches this account has money in just now, by the name the room gives each: what it began the match with, and how far
   * below nothing the match has taken the bank so far (owed back out of the match's own later winnings, and forgotten when it ends).
   */
  open?: Record<string, { stake: number; debt: number; at: number }>
  /** the last few network addresses this account was logged into from: the ones a flood of guesses from elsewhere cannot lock out */
  nets?: string[]
  /** the password was set by an admin and the owner has not chosen their own yet */
  mustChange?: boolean
}
/** One line of an account's bank history: what changed, what the bank then held, and why. */
export interface BankLine { at: number; delta: number; bank: number; why: string }
interface Session { account: string; expires: number }
/** `until` is when it ends; absent for one that stands until it is lifted. */
export interface Ban { id: string; why: string; at: number; by: string; until?: number }
/** Someone who may play but not chat or send emotes, until then. */
export interface Mute { id: string; why: string; at: number; by: string; until: number }
export interface Report extends ReportIn { n: number; at: number; /** how it was settled, once it was */ done?: { by: string; at: number; what: string } }
export interface AuditLine { at: number; by: string; what: string }

/** Where the book keeps its records. Writes are handed over and not waited for; only an account's saved progress is read back. */
export interface BookStore {
  get(key: string): Promise<unknown>
  put(key: string, value: unknown): void
  delete(key: string): void
}

export type LoginResult =
  | { ok: true; session: string; account: AccountView; data: Progress; /** nothing has been saved to this account yet */ fresh: boolean }
  | { ok: false; why: 'wrong' | 'locked' | 'disabled' }
/** Who a socket turned out to be, or why it is turned away. */
export type Admit = { ok: true; id: string; /** set for an account: the money it brings */ bank?: number; /** set while they may not chat: when that ends */ muted?: number } | { ok: false; why: Refusal; until?: number; note?: string }
export type Done<T = object> = ({ ok: true } & T) | { ok: false; why: string }

const MAX_FAILS = 8
const LOCK_MS = 15 * 60_000
/** a match that has not been heard from for this long no longer holds any of an account's money */
const STAKE_MS = 3 * 3600_000
/** an account brings its bank to no more matches at once than this */
const MAX_OPEN = 4
/** wrong passwords for one name, from everywhere together, before addresses it has never been logged into from get far fewer tries for a while */
const WIDE_FAILS = 40
const MAX_SESSIONS_EACH = 10
const KEEP_AUDIT = 400
const KEEP_BANK_LINES = 200
const KEEP_REPORTS = 200
/** the longest a timed ban or a mute can be asked for: a year */
const MAX_HOURS = 24 * 366
/** as many rounds as the Workers runtime will do */
const ROUNDS = 100_000
/** the shortest deployment secret that is accepted as the built-in admin's password */
export const MASTER_MIN = 24

const hex = (bytes: Uint8Array): string => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
const unhex = (s: string): Uint8Array<ArrayBuffer> => { const out = new Uint8Array(s.length >> 1); for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16); return out }
const random = (n: number): string => hex(crypto.getRandomValues(new Uint8Array(n)))
const sha = async (s: string): Promise<string> => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))

/** A password stretched with its salt, so a stolen book does not give the passwords away. */
export async function hashPassword(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt: unhex(salt), iterations: ROUNDS }, key, 256)))
}

/** Compared in a time that does not depend on where two strings first differ. */
function same(a: string, b: string): boolean {
  let off = a.length ^ b.length
  for (let i = 0; i < a.length; i++) off |= a.charCodeAt(i) ^ (b.charCodeAt(i % (b.length || 1)) || 0)
  return off === 0
}

export const view = (a: Account): AccountView => ({ id: a.id, username: a.username, role: a.role, bank: a.bank, disabled: a.disabled, created: a.created, lastLogin: a.lastLogin, savedAt: a.savedAt, ...(a.mustChange ? { mustChange: true } : {}) })
const goodPassword = (p: unknown, role: Role = 'user'): p is string => typeof p === 'string' && p.length >= (role === 'user' ? PASSWORD_MIN : ADMIN_PASSWORD_MIN) && p.length <= PASSWORD_MAX
const money = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) ? Math.min(MAX_BANK, Math.max(0, Math.round(n))) : null)

/**
 * Every account, session, ban and setting, with no Workers APIs in it, so it can be tested with a fake clock and a plain map.
 * The Durable Object in accounts.ts is a thin shell around this. Accounts are made by an admin only: there is no way to sign up.
 */
export class AccountBook {
  private accounts = new Map<string, Account>()
  private byName = new Map<string, string>()
  private sessions = new Map<string, Session>()
  private banned = new Map<string, Ban>()
  private status: Settings = { ...DEFAULT_SETTINGS }
  private log: AuditLine[] = []
  private ledgers = new Map<string, BankLine[]>()
  /** how many times people logged in on each day (UTC), for the last 90 */
  private logins: Record<string, number> = {}
  private muted = new Map<string, Mute>()
  private reports: Report[] = []
  /** wrong passwords, counted for each name tried from each network address: only in memory, and the same for names that do not exist */
  private tries = new Map<string, { fails: number; until: number; at: number }>()

  /** `stored` is everything the store held when the book was opened, saved progress left out. */
  constructor(private store: BookStore, stored: Iterable<[string, unknown]> = []) {
    for (const [key, value] of stored) {
      if (key.startsWith('a:')) { const a = value as Account; this.accounts.set(a.id, a); this.byName.set(a.key, a.id) }
      else if (key.startsWith('s:')) this.sessions.set(key.slice(2), value as Session)
      else if (key.startsWith('b:')) this.banned.set(key.slice(2), value as Ban)
      else if (key.startsWith('m:')) this.muted.set(key.slice(2), value as Mute)
      else if (key.startsWith('r:')) this.reports.push(value as Report)
      else if (key.startsWith('l:')) this.ledgers.set(key.slice(2), value as BankLine[])
      else if (key === 'settings') this.status = { ...DEFAULT_SETTINGS, ...(value as Partial<Settings>) }
      else if (key === 'audit') this.log = value as AuditLine[]
      else if (key === 'logins') this.logins = value as Record<string, number>
    }
  }

  private keep(a: Account): void { this.store.put(`a:${a.id}`, a) }

  private note(by: string, what: string, now: number): void {
    this.log.push({ at: now, by, what })
    if (this.log.length > KEEP_AUDIT) this.log = this.log.slice(-KEEP_AUDIT)
    this.store.put('audit', this.log)
  }

  /** Writes a change to a bank in its history. What one match does in a row is one line. */
  private banked(a: Account, delta: number, why: string, now: number): void {
    if (!delta) return
    const lines = this.ledgers.get(a.id) ?? [], last = lines[lines.length - 1]
    if (last && last.why === why && why.startsWith('room ')) { last.delta += delta; last.bank = a.bank; last.at = now }
    else lines.push({ at: now, delta, bank: a.bank, why })
    this.ledgers.set(a.id, lines.slice(-KEEP_BANK_LINES))
    this.store.put(`l:${a.id}`, this.ledgers.get(a.id))
  }

  /** An account's bank history, newest first. */
  ledger(id: string): BankLine[] { return [...(this.ledgers.get(id) ?? [])].reverse() }

  /** The ban on someone, if one stands. One that has run out is taken away here. */
  private banOf(id: string, now: number): Ban | null {
    const b = this.banned.get(id)
    if (!b) return null
    if (b.until && b.until <= now) { this.banned.delete(id); this.store.delete(`b:${id}`); return null }
    return b
  }

  /** When someone's mute ends, or 0 if they may chat. */
  mutedUntil(id: string, now: number): number {
    const m = this.muted.get(id)
    if (!m) return 0
    if (m.until <= now) { this.muted.delete(id); this.store.delete(`m:${id}`); return 0 }
    return m.until
  }

  private endSessions(id: string): void {
    for (const [hash, s] of this.sessions) if (s.account === id) { this.sessions.delete(hash); this.store.delete(`s:${hash}`) }
  }

  private make(username: string, role: Role, salt: string, hash: string, now: number): Account {
    let id = random(8)
    while (this.accounts.has(id)) id = random(8)
    const a: Account = { id, username, key: username.toLowerCase(), role, bank: 0, disabled: false, created: now, lastLogin: 0, savedAt: 0, salt, hash }
    this.accounts.set(id, a)
    this.byName.set(a.key, id)
    this.keep(a)
    return a
  }

  // ---------- anyone ----------

  /** How the game is being run at this moment: the notice if it is its time, and no new rooms once maintenance has begun. */
  getStatus(now: number): Status {
    const s = this.status, shown = (!s.noticeFrom || now >= s.noticeFrom) && (!s.noticeUntil || now < s.noticeUntil)
    return { notice: shown ? s.notice : '', guests: s.guests, rooms: s.rooms && !(s.closingAt && now >= s.closingAt), ...(s.closingAt ? { closingAt: s.closingAt } : {}) }
  }

  /** Everything the operator has set, as it was set. */
  settings(): Settings { return { ...this.status } }

  /**
   * A username and a password for a session. `master` is the deployment's admin secret: it always opens the built-in
   * `admin` account, making it the first time, so there is a way in on a new server and a way back for an admin who is locked out.
   * The secret itself is never kept: an account made from it has no password of its own, so a secret that is changed stops working at once.
   * `net` is the network address asking. Tries are counted for each name from each address, so guessing is slow and one stranger
   * cannot lock the owner out from somewhere else (many addresses together can, from a new address: see below); a name that does not exist is counted just the same, so the answer does not say which names do.
   */
  async login(username: unknown, password: unknown, now: number, master?: string, net = ''): Promise<LoginResult> {
    if (typeof username !== 'string' || typeof password !== 'string' || password.length > PASSWORD_MAX) return { ok: false, why: 'wrong' }
    // an IPv6 address is counted with its whole /48: one customer can have that many /64s to guess from
    const from = net.includes(':') ? net.split(':').slice(0, 3).join(':') : net
    const key = username.trim().toLowerCase().slice(0, 40), gate = `${key}|${from}`, all = `${key}|`
    let a = this.accounts.get(this.byName.get(key) ?? '')
    // Guessing from many addresses at once is counted for the name as a whole. When that runs out, an address the account
    // has never been logged into from gets two tries instead of eight, and those addresses share a fixed number of
    // further tries (below). Once that is spent, a new address is refused for the rest of the window even with the
    // right password. That is the accepted price of stopping guesses spread over many addresses: an address the account
    // has used before, and the deployment secret, still get in, and the refusal ends by itself after LOCK_MS.
    const known = !!from && !!a?.nets?.includes(from)
    const count = (k: string, most: number): boolean => {
      const was = this.tries.get(k)
      if (was && was.until > now) return false
      // the try is counted before anything is waited for, so many sent at once are each counted
      const t = was && now - was.at < LOCK_MS ? was : { fails: 0, until: 0, at: now }
      if (++t.fails >= most) { t.fails = 0; t.until = now + LOCK_MS }
      this.tries.set(k, t)
      return true
    }
    const flooded = (this.tries.get(all)?.until ?? 0) > now
    if (!count(gate, flooded && !known ? 2 : MAX_FAILS)) return { ok: false, why: 'locked' }
    count(all, WIDE_FAILS)
    const over = flooded && !known && !count(`${key}|+`, WIDE_FAILS)
    if (this.tries.size > 5000) for (const [k, t] of this.tries) if (t.until <= now && now - t.at >= LOCK_MS) this.tries.delete(k)

    const byMaster = key === 'admin' && !!master && master.length >= MASTER_MIN && same(await sha(password), await sha(master))
    if (byMaster) {
      if (!a) { a = this.make('admin', 'admin', random(16), '', now); this.note('server', 'made the built-in admin account', now) }
      // whoever holds the secret runs the game: nothing another admin did to this account stands in the way
      a.role = 'admin'; a.disabled = false; delete a.mustChange
      if (this.banned.delete(a.id)) this.store.delete(`b:${a.id}`)
    } else {
      if (over) return { ok: false, why: 'locked' }
      // an unknown name takes as long to refuse as a wrong password
      const right = same(await hashPassword(password, a?.salt ?? '00'.repeat(16)), a?.hash || 'x')
      if (!a || !a.hash || !right) return { ok: false, why: 'wrong' }
      if (a.disabled || this.banOf(a.id, now)) return { ok: false, why: 'disabled' }
    }
    this.tries.delete(gate)
    const wide = this.tries.get(all)
    if (wide && wide.fails > 0) wide.fails--
    if (from) a.nets = [from, ...(a.nets ?? []).filter(n => n !== from)].slice(0, 5)
    a.lastLogin = now
    this.keep(a)
    const today = new Date(now).toISOString().slice(0, 10), oldest = new Date(now - 90 * 86_400_000).toISOString().slice(0, 10)
    this.logins[today] = (this.logins[today] ?? 0) + 1
    for (const day of Object.keys(this.logins)) if (day < oldest) delete this.logins[day]
    this.store.put('logins', this.logins)
    // sessions that have run out go, and an account that logs in on too many devices loses its oldest
    for (const [hash, s] of this.sessions) if (s.expires <= now) { this.sessions.delete(hash); this.store.delete(`s:${hash}`) }
    const mine = [...this.sessions].filter(([, s]) => s.account === a.id).sort((x, y) => x[1].expires - y[1].expires)
    for (const [hash] of mine.slice(0, Math.max(0, mine.length - MAX_SESSIONS_EACH + 1))) { this.sessions.delete(hash); this.store.delete(`s:${hash}`) }
    const session = random(32), hash = await sha(session), kept: Session = { account: a.id, expires: now + SESSION_MS }
    this.sessions.set(hash, kept)
    this.store.put(`s:${hash}`, kept)
    const data = cleanProgress(await this.store.get(`d:${a.id}`)) ?? {}
    return { ok: true, session, account: view(a), data, fresh: a.savedAt === 0 }
  }

  /** The account a session belongs to, if the session is still good and the account still open. A banned account is nobody, admin or not. */
  async who(session: unknown, now: number): Promise<Account | null> {
    const a = await this.holder(session, now)
    return a && !this.banOf(a.id, now) ? a : null
  }

  private async holder(session: unknown, now: number): Promise<Account | null> {
    if (typeof session !== 'string' || session.length !== 64) return null
    const s = this.sessions.get(await sha(session))
    if (!s || s.expires <= now) return null
    const a = this.accounts.get(s.account)
    return a && !a.disabled ? a : null
  }

  /** What an account can bring to a new match: its bank, less what it began any match still being played with. Nothing, once it is in too many. */
  private free(a: Account, now: number): number {
    let held = 0, live = 0
    for (const o of Object.values(a.open ?? {})) if (now - o.at < STAKE_MS) { held += o.stake; live++ }
    return live >= MAX_OPEN ? 0 : Math.max(0, a.bank - held)
  }

  /**
   * A room is about to start a match: what each account in it may bring is worked out here and now, and set aside in the
   * same breath, so two rooms starting together cannot both be given the same money. `out` are the people who may not play at all.
   */
  reserve(room: string, ids: string[], now: number): { bank: Record<string, number>; out: string[] } {
    const bank: Record<string, number> = {}, out: string[] = []
    for (const id of ids.slice(0, 16)) {
      if (this.banOf(id, now)) { out.push(id); continue }
      const a = this.accounts.get(id)
      if (!a) continue
      if (a.disabled) { out.push(id); continue }
      const open = (a.open ??= {})
      // whatever this room held before is over: a room plays one match at a time
      delete open[room]
      for (const [key, k] of Object.entries(open)) if (now - k.at >= STAKE_MS) delete open[key]
      const free = this.free(a, now)
      open[room] = { stake: free, debt: 0, at: now }
      bank[id] = free
      this.keep(a)
    }
    return { bank, out }
  }

  /** The match did not start after all: the money is free again. */
  release(room: string, ids: string[]): void {
    for (const id of ids.slice(0, 16)) {
      const a = this.accounts.get(id)
      if (a?.open?.[room]) { delete a.open[room]; this.keep(a) }
    }
  }

  async logout(session: unknown): Promise<void> {
    if (typeof session !== 'string') return
    const hash = await sha(session)
    if (this.sessions.delete(hash)) this.store.delete(`s:${hash}`)
  }

  /**
   * A socket says who it is. With a session it is that account, whatever key its browser holds; without one it is the
   * guest its browser's key makes it, as before there were accounts.
   */
  async admit(session: unknown, guestId: string, now: number): Promise<Admit> {
    if (session !== undefined && session !== null) {
      const a = await this.holder(session, now)
      if (!a) return { ok: false, why: 'session' }
      return this.turnedAway(a.id, now) ?? { ok: true, id: a.id, bank: this.free(a, now), ...this.quiet(a.id, now) }
    }
    return this.turnedAway(guestId, now) ?? (this.status.guests ? { ok: true, id: guestId, ...this.quiet(guestId, now) } : { ok: false, why: 'login' })
  }

  /** What a banned player is told: that they are, until when, and why. */
  private turnedAway(id: string, now: number): (Admit & { ok: false }) | null {
    const b = this.banOf(id, now)
    return b ? { ok: false, why: 'banned', ...(b.until ? { until: b.until } : {}), ...(b.why ? { note: b.why } : {}) } : null
  }

  private quiet(id: string, now: number): { muted?: number } {
    const until = this.mutedUntil(id, now)
    return until ? { muted: until } : {}
  }

  /** Who is asking, for the requests that are not sockets: an account's id, a guest's, or nobody if they are banned or their session is no good. */
  async identify(session: unknown, guestId: string, now: number): Promise<string> {
    const got = await this.admit(session, guestId, now)
    // these are small requests about things already made (a map, a cup, a replay): a guest is not turned away from them
    return got.ok ? got.id : got.why === 'login' ? guestId : ''
  }

  async saveProgress(session: unknown, raw: unknown, now: number): Promise<Done> {
    const a = await this.who(session, now), data = cleanProgress(raw)
    if (!a) return { ok: false, why: 'session' }
    if (!data) return { ok: false, why: 'too big' }
    this.store.put(`d:${a.id}`, data)
    a.savedAt = now
    this.keep(a)
    return { ok: true }
  }

  async changePassword(session: unknown, old: unknown, next: unknown, now: number): Promise<Done> {
    const a = await this.who(session, now)
    if (!a) return { ok: false, why: 'session' }
    if (!goodPassword(next, a.role)) return { ok: false, why: 'short' }
    if (typeof old !== 'string' || old.length > PASSWORD_MAX || !a.hash || !same(await hashPassword(old, a.salt), a.hash)) return { ok: false, why: 'wrong' }
    // the same one again is not a password of their own
    if (next === old) return { ok: false, why: 'same' }
    a.salt = random(16)
    a.hash = await hashPassword(next, a.salt)
    delete a.mustChange
    this.keep(a)
    // every other device is logged out: whoever else held a session held it under the old password
    const mine = await sha(session as string)
    for (const [hash, s] of this.sessions) if (s.account === a.id && hash !== mine) { this.sessions.delete(hash); this.store.delete(`s:${hash}`) }
    return { ok: true }
  }

  /**
   * A room reports what its match has won or lost for each account since it last said; `match` is the room's code (a room
   * plays one match at a time), and `final` says it is over. A bank never goes below nothing, but what a match takes below nothing is
   * remembered for as long as the match lasts and comes out of its later winnings first: losing more than is there and then
   * winning it back must not leave more than there was. `stake` comes with the first report: the money the match began with,
   * which no other match can draw on until this one ends.
   */
  pay(changes: { id: string; delta: number; stake?: number }[], match: string, final: boolean, now: number): void {
    for (const c of changes.slice(0, 16)) {
      const a = this.accounts.get(c.id)
      if (!a) continue
      const open = (a.open ??= {}), o = (open[match] ??= { stake: 0, debt: 0, at: now })
      o.at = now
      if (typeof c.stake === 'number') o.stake = money(c.stake) ?? 0
      if (Number.isFinite(c.delta)) {
        const true_ = a.bank - o.debt + Math.round(c.delta), before = a.bank
        a.bank = Math.min(this.status.bankCap, Math.max(0, true_))
        o.debt = Math.max(0, -true_)
        this.banked(a, a.bank - before, `room ${match}`, now)
      }
      if (final) delete open[match]
      // only matches that were abandoned are let go: one still being played keeps its hold and what it owes
      for (const [key, k] of Object.entries(open)) if (now - k.at >= STAKE_MS) delete open[key]
      this.keep(a)
    }
  }

  // ---------- admins ----------

  /**
   * The admin a session belongs to, or null; with `need` 'mod', a moderator's will do. With `what`, the thing they are
   * about to do is written in the log.
   */
  async admin(session: unknown, now: number, what?: string, need: 'mod' | 'admin' = 'admin'): Promise<Account | null> {
    const a = await this.who(session, now)
    // a password an admin handed out is not enough to run the game with: the owner chooses their own first
    if (!a || a.mustChange || (a.role !== 'admin' && !(need === 'mod' && a.role === 'mod'))) return null
    if (what) this.note(a.username, what, now)
    return a
  }

  async create(by: Account, username: unknown, password: unknown, role: unknown, now: number): Promise<Done<{ account: AccountView }>> {
    if (typeof username !== 'string' || !USERNAME.test(username.trim())) return { ok: false, why: 'bad username' }
    if (role !== undefined && !isRole(role)) return { ok: false, why: 'no such role' }
    if (!goodPassword(password, role ?? 'user')) return { ok: false, why: 'short' }
    const name = username.trim()
    if (this.byName.has(name.toLowerCase())) return { ok: false, why: 'taken' }
    const salt = random(16)
    const a = this.make(name, role ?? 'user', salt, await hashPassword(password, salt), now)
    // the admin knows this password: the owner is asked for one of their own the first time they log in
    a.mustChange = true
    this.keep(a)
    this.note(by.username, `created ${a.role} ${a.username}`, now)
    return { ok: true, account: view(a) }
  }

  list(q = ''): (AccountView & { banned: boolean; sessions: number })[] {
    const find = q.trim().toLowerCase()
    return [...this.accounts.values()].filter(a => !find || a.key.includes(find) || a.id.startsWith(find))
      .sort((a, b) => b.lastLogin - a.lastLogin || b.created - a.created)
      .map(a => ({ ...view(a), banned: this.banned.has(a.id), muted: this.muted.has(a.id), sessions: [...this.sessions.values()].filter(s => s.account === a.id).length }))
  }

  async progressOf(id: string): Promise<Progress | null> {
    return this.accounts.has(id) ? cleanProgress(await this.store.get(`d:${id}`)) ?? {} : null
  }

  /** One change to one account. The last admin can not be removed, disabled or made an ordinary user: someone has to hold the keys. */
  async change(by: Account, id: string, action: unknown, value: unknown, now: number): Promise<Done> {
    const a = this.accounts.get(id)
    if (!a) return { ok: false, why: 'no such account' }
    const admins = [...this.accounts.values()].filter(k => k.role === 'admin' && !k.disabled).length
    const lastAdmin = a.role === 'admin' && !a.disabled && admins <= 1
    switch (action) {
      case 'password':
        if (!goodPassword(value, a.role)) return { ok: false, why: 'short' }
        a.salt = random(16); a.hash = await hashPassword(value, a.salt)
        a.mustChange = true
        // whoever was using the old password is out
        this.endSessions(id)
        break
      case 'disable':
        if (lastAdmin) return { ok: false, why: 'last admin' }
        a.disabled = true
        this.endSessions(id)
        break
      case 'enable': a.disabled = false; break
      case 'role':
        if (!isRole(value)) return { ok: false, why: 'no such role' }
        if (value !== 'admin' && lastAdmin) return { ok: false, why: 'last admin' }
        a.role = value
        break
      case 'bank': {
        const n = money(value)
        if (n === null) return { ok: false, why: 'not a number' }
        if (n > this.status.bankCap) return { ok: false, why: 'over the cap' }
        const before = a.bank
        a.bank = n
        this.banked(a, n - before, `set by ${by.username}`, now)
        break
      }
      case 'fund': {
        // money given, or with a minus taken: on top of whatever a match under way is doing to the bank
        if (typeof value !== 'number' || !Number.isFinite(value) || Math.round(value) === 0) return { ok: false, why: 'not a number' }
        const before = a.bank
        // a bank already over a cap that was lowered since is left as it is: adding never takes money away
        const n = Math.round(value)
        a.bank = n > 0 ? Math.max(before, Math.min(this.status.bankCap, before + n)) : Math.max(0, before + n)
        if (a.bank === before) return { ok: false, why: value > 0 ? 'over the cap' : 'nothing to take' }
        this.banked(a, a.bank - before, `${value > 0 ? 'added' : 'taken'} by ${by.username}`, now)
        this.keep(a)
        this.note(by.username, `${value > 0 ? 'added' : 'took'} ${Math.abs(a.bank - before)} ${value > 0 ? 'to' : 'from'} the bank of ${a.username}`, now)
        return { ok: true }
      }
      case 'signout': this.endSessions(id); break
      case 'wipe': this.store.delete(`d:${id}`); a.savedAt = 0; break
      case 'delete':
        if (lastAdmin) return { ok: false, why: 'last admin' }
        this.endSessions(id)
        this.accounts.delete(id); this.byName.delete(a.key)
        this.store.delete(`a:${id}`); this.store.delete(`d:${id}`); this.store.delete(`l:${id}`); this.ledgers.delete(id)
        this.note(by.username, `deleted account ${a.username}`, now)
        return { ok: true }
      default: return { ok: false, why: 'no such action' }
    }
    this.keep(a)
    this.note(by.username, `${action === 'bank' ? `set bank to ${a.bank} for` : action === 'role' ? `made ${a.role}:` : `${String(action)}:`} ${a.username}`, now)
    return { ok: true }
  }

  /** Who a ban or a mute may be put on, by whom. Null when it may. */
  private mayNot(by: Account, id: unknown): string | null {
    if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) return 'bad id'
    if (id === by.id) return 'that is you'
    // an admin is not banned while they hold the keys: take the role away first
    const role = this.accounts.get(id)?.role
    if (role === 'admin') return 'is an admin'
    // and a moderator does not ban another: that is for an admin to settle
    if (role === 'mod' && by.role !== 'admin') return 'is staff'
    return null
  }

  /** How long, in hours, as a moment; 0 for no end. */
  private ends(hours: unknown, now: number): number {
    return typeof hours === 'number' && Number.isFinite(hours) && hours > 0 ? now + Math.min(MAX_HOURS, hours) * 3600_000 : 0
  }

  /** A ban is on an id: an account's, or the one a guest's browser key makes. With `hours` it ends by itself. */
  ban(by: Account, id: unknown, why: unknown, now: number, hours?: unknown): Done {
    const no = this.mayNot(by, id)
    if (no || typeof id !== 'string') return { ok: false, why: no ?? 'bad id' }
    const until = this.ends(hours, now)
    const b: Ban = { id, why: typeof why === 'string' ? why.slice(0, 120) : '', at: now, by: by.username, ...(until ? { until } : {}) }
    this.banned.set(id, b)
    this.store.put(`b:${id}`, b)
    this.endSessions(id)
    this.note(by.username, `banned ${this.accounts.get(id)?.username ?? id}${until ? ` for ${Math.round((until - now) / 3600_000)} h` : ''}`, now)
    return { ok: true }
  }

  /** A mute always ends: a day, unless it is said how long. Gives the moment it ends, for the rooms to be told. */
  mute(by: Account, id: unknown, why: unknown, now: number, hours?: unknown): Done<{ until: number }> {
    const no = this.mayNot(by, id)
    if (no || typeof id !== 'string') return { ok: false, why: no ?? 'bad id' }
    const until = this.ends(hours, now) || now + 86_400_000
    const m: Mute = { id, why: typeof why === 'string' ? why.slice(0, 120) : '', at: now, by: by.username, until }
    this.muted.set(id, m)
    this.store.put(`m:${id}`, m)
    this.note(by.username, `muted ${this.accounts.get(id)?.username ?? id} for ${Math.round((until - now) / 3600_000)} h`, now)
    return { ok: true, until }
  }

  unmute(by: Account, id: string, now: number): Done {
    // like a ban: one put on a moderator is an admin's to lift, and never the moderator's own
    if ((this.accounts.get(id)?.role ?? 'user') !== 'user' && by.role !== 'admin') return { ok: false, why: 'is staff' }
    if (!this.muted.delete(id)) return { ok: false, why: 'not muted' }
    this.store.delete(`m:${id}`)
    this.note(by.username, `lifted the mute on ${this.accounts.get(id)?.username ?? id}`, now)
    return { ok: true }
  }

  mutes(now: number): (Mute & { username?: string })[] {
    return [...this.muted.values()].filter(m => m.until > now).sort((a, b) => b.at - a.at).map(m => ({ ...m, ...(this.accounts.get(m.id) ? { username: this.accounts.get(m.id)!.username } : {}) }))
  }

  /** A room hands on one player's complaint about another. The newest are kept. */
  report(r: ReportIn, now: number): void {
    const text = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').slice(0, most) : '')
    // one person can have only so many complaints waiting, so nobody fills the list alone
    if (this.reports.filter(k => !k.done && k.by === r.by).length >= 5) return
    // A guest is whoever their browser says, so all guests together have one allowance. When it is full, or the whole
    // list is full of open reports, a new guest report can only take the place of an older one from its own room, and
    // only if that room is the one with the most waiting: a flood pushes out its own and nobody else's. Otherwise the
    // new report is not kept. That is the accepted price: while one room floods, a guest elsewhere may go unheard until
    // an admin settles some; an account holder's report is always kept.
    if (!this.accounts.has(r.by)) {
      const open = this.reports.filter(k => !k.done), waiting = open.filter(k => !this.accounts.has(k.by))
      if (waiting.length >= 30 || open.length >= KEEP_REPORTS) {
        if (!waiting.length) return
        const perRoom = new Map<string, number>()
        for (const k of waiting) perRoom.set(k.room, (perRoom.get(k.room) ?? 0) + 1)
        const room = typeof r.room === 'string' ? r.room.slice(0, 8) : '', own = perRoom.get(room) ?? 0
        if (!own || own < Math.max(...perRoom.values())) return
        const gone = waiting.filter(k => k.room === room).reduce((a, b) => (b.at < a.at ? b : a))
        this.reports.splice(this.reports.indexOf(gone), 1)
        this.store.delete(`r:${gone.n}`)
      }
    }
    const n = this.reports.reduce((most, k) => Math.max(most, k.n), 0) + 1
    const kept: Report = { n, at: now, room: text(r.room, 8), by: text(r.by, 16), byName: text(r.byName, 24), target: text(r.target, 16), targetName: text(r.targetName, 24), reason: text(r.reason, 200), chat: (Array.isArray(r.chat) ? r.chat : []).slice(-30).map(l => text(l, 260)) }
    this.reports.push(kept)
    this.store.put(`r:${n}`, kept)
    // when there are too many, the oldest settled one goes first, and an open one only when none is settled
    while (this.reports.length > KEEP_REPORTS) {
      const settled = this.reports.filter(k => k.done), gone = (settled.length ? settled : this.reports).reduce((a, b) => (b.at < a.at ? b : a))
      this.reports.splice(this.reports.indexOf(gone), 1)
      this.store.delete(`r:${gone.n}`)
    }
  }

  /** Reports, those still open first and then the newest. */
  reportList(): Report[] { return [...this.reports].sort((a, b) => Number(!!a.done) - Number(!!b.done) || b.at - a.at) }

  /** Marks a report as dealt with, and says how. */
  settle(by: Account, n: unknown, what: unknown, now: number): Done {
    const r = this.reports.find(k => k.n === n)
    if (!r) return { ok: false, why: 'no such report' }
    r.done = { by: by.username, at: now, what: typeof what === 'string' ? what.slice(0, 40) : 'dismissed' }
    this.store.put(`r:${r.n}`, r)
    this.note(by.username, `settled report ${r.n} on ${r.targetName || r.target}: ${r.done.what}`, now)
    return { ok: true }
  }

  unban(by: Account, id: string, now: number): Done {
    // a ban an admin put on a moderator is not another moderator's to lift
    if ((this.accounts.get(id)?.role ?? 'user') !== 'user' && by.role !== 'admin') return { ok: false, why: 'is staff' }
    if (!this.banned.delete(id)) return { ok: false, why: 'not banned' }
    this.store.delete(`b:${id}`)
    this.note(by.username, `lifted the ban on ${this.accounts.get(id)?.username ?? id}`, now)
    return { ok: true }
  }

  bans(now = 0): (Ban & { username?: string })[] {
    return [...this.banned.values()].filter(b => !b.until || b.until > now).sort((a, b) => b.at - a.at).map(b => ({ ...b, ...(this.accounts.get(b.id) ? { username: this.accounts.get(b.id)!.username } : {}) }))
  }

  setBalance(by: Account, group: unknown, id: unknown, raw: unknown, now: number): Done {
    const balance = editBalance(this.status.balance, group, id, raw)
    if (typeof balance === 'string') return { ok: false, why: balance }
    this.status = { ...this.status, balance }
    this.store.put('settings', this.status)
    this.note(by.username, `${raw === null ? 'reset' : 'updated'} balance for ${group}/${id}`, now)
    return { ok: true }
  }

  setStatus(by: Account, raw: unknown, now: number): Settings {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>
    const moment = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= now + 5 * 366 * 86_400_000 ? Math.round(v) : null)
    for (const key of ['noticeFrom', 'noticeUntil', 'closingAt'] as const) { const at = moment(r[key]); if (at !== null) this.status[key] = at }
    if (typeof r.cash === 'number' && CASH_CHOICES.includes(r.cash)) this.status.cash = r.cash
    if (typeof r.prices === 'number' && Number.isFinite(r.prices)) this.status.prices = Math.min(PRICE_PCT.max, Math.max(PRICE_PCT.min, Math.round(r.prices)))
    const cap = money(r.bankCap)
    if (cap !== null) this.status.bankCap = cap
    if (typeof r.notice === 'string') this.status.notice = r.notice.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200)
    if (typeof r.guests === 'boolean') this.status.guests = r.guests
    if (typeof r.rooms === 'boolean') this.status.rooms = r.rooms
    this.store.put('settings', this.status)
    const s = this.status, at = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
    this.note(by.username, `settings: guests ${s.guests ? 'on' : 'off'}, new rooms ${s.rooms ? 'on' : 'off'}, notice ${s.notice ? `"${s.notice}"` : 'none'}${s.closingAt ? `, maintenance from ${at(s.closingAt)}` : ''}, start cash ${s.cash}, shop prices ${s.prices}%, bank cap ${s.bankCap}`, now)
    return this.settings()
  }

  audit(): AuditLine[] { return [...this.log].reverse() }

  /** Everything the book holds that an admin may take away as a file. Never a password, a session, or anything made from one. */
  exportAll(by: Account, now: number) {
    this.note(by.username, 'exported the data', now)
    const name = (id: string) => this.accounts.get(id)?.username ?? ''
    return {
      at: now, settings: this.settings(), accounts: this.list(), bans: this.bans(now), mutes: this.mutes(now), reports: this.reportList(), audit: this.audit(),
      bank: [...this.ledgers].flatMap(([id, lines]) => lines.map(l => ({ id, username: name(id), ...l }))).sort((a, b) => b.at - a.at),
    }
  }

  /** For the panel's charts: logins and new accounts on each day (UTC) that had any. */
  daily(): Record<string, { logins: number; accounts: number }> {
    const out: Record<string, { logins: number; accounts: number }> = {}
    const at = (day: string) => (out[day] ??= { logins: 0, accounts: 0 })
    for (const [day, n] of Object.entries(this.logins)) at(day).logins = n
    for (const a of this.accounts.values()) at(new Date(a.created).toISOString().slice(0, 10)).accounts++
    return out
  }

  counts(now: number): { accounts: number; admins: number; disabled: number; banned: number; muted: number; reports: number; sessions: number; bank: number; activeWeek: number } {
    const all = [...this.accounts.values()]
    return {
      accounts: all.length, admins: all.filter(a => a.role === 'admin').length, disabled: all.filter(a => a.disabled).length, banned: this.bans(now).length, muted: this.mutes(now).length, reports: this.reports.filter(r => !r.done).length,
      sessions: [...this.sessions.values()].filter(s => s.expires > now).length, bank: all.reduce((sum, a) => sum + a.bank, 0),
      activeWeek: all.filter(a => now - a.lastLogin < 7 * 86_400_000).length,
    }
  }

  /** usernames for a list of ids, for the screens that show players by id */
  names(ids: string[]): Record<string, string> {
    const out: Record<string, string> = {}
    for (const id of ids) { const a = this.accounts.get(id); if (a) out[id] = a.username }
    return out
  }
}
