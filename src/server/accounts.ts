import { balanceRows } from '../shared/balance'
import { DurableObject } from 'cloudflare:workers'
import type { Progress, ReportIn, Role, Settings, Status } from '../shared/account'
import { AccountBook, view, type Admit, type AuditLine, type Ban, type BankLine, type Mute, type Report, type Done, type LoginResult } from './accountBook'
import type { AccountView } from '../shared/account'
import type { Env } from './index'

/**
 * The accounts: who may log in, their sessions, their money and saved progress, the bans and the operator's settings.
 * There is one of these. Every rule is in AccountBook; this class is storage and the door to it.
 */
export class Accounts extends DurableObject<Env> {
  private book!: AccountBook

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    void ctx.blockConcurrencyWhile(async () => {
      // everything but saved progress is small and is held in memory; progress is read when it is asked for
      const stored: [string, unknown][] = []
      for (const prefix of ['a:', 's:', 'b:', 'l:', 'm:', 'r:', 'settings', 'audit', 'logins']) for (const pair of await ctx.storage.list({ prefix })) stored.push(pair)
      this.book = new AccountBook({
        get: key => ctx.storage.get(key),
        put: (key, value) => { void ctx.storage.put(key, value) },
        delete: key => { void ctx.storage.delete(key) },
      }, stored)
    })
  }

  status(): Status { return this.book.getStatus(Date.now()) }
  /** what a new room is made with: the money everyone starts on, and what the shop charges in percent */
  economy(): Pick<Settings, 'cash' | 'prices' | 'balance'> { const { cash, prices, balance } = this.book.settings(); return { cash, prices, balance } }
  login(username: unknown, password: unknown, net: string): Promise<LoginResult> { return this.book.login(username, password, Date.now(), this.env.ADMIN_PASSWORD, net) }
  logout(session: unknown): Promise<void> { return this.book.logout(session) }
  async me(session: unknown): Promise<AccountView | null> { const a = await this.book.who(session, Date.now()); return a ? view(a) : null }
  admit(session: unknown, guestId: string): Promise<Admit> { return this.book.admit(session, guestId, Date.now()) }
  /** when this player's mute ends, or 0 if they may chat */
  mutedUntil(id: string): number { return this.book.mutedUntil(id, Date.now()) }
  identify(session: unknown, guestId: string): Promise<string> { return this.book.identify(session, guestId, Date.now()) }
  saveProgress(session: unknown, data: unknown): Promise<Done> { return this.book.saveProgress(session, data, Date.now()) }
  changePassword(session: unknown, old: unknown, next: unknown): Promise<Done> { return this.book.changePassword(session, old, next, Date.now()) }
  pay(changes: { id: string; delta: number; stake?: number }[], match: string, final: boolean): void { this.book.pay(changes, match, final, Date.now()) }

  /** Which of these ids are accounts, and under what username. An id that is missing from the answer is a guest's, or nobody's. */
  reserve(room: string, ids: string[]): { bank: Record<string, number>; out: string[] } { return this.book.reserve(room, ids, Date.now()) }
  release(room: string, ids: string[]): void { this.book.release(room, ids) }
  /** a room hands on a player's complaint */
  report(r: ReportIn): void { this.book.report(r, Date.now()) }
  usernames(ids: string[]): Record<string, string> { return this.book.names(ids.slice(0, 200)) }

  /** True for an admin's session, or with `need` 'mod' a moderator's. With `what`, the thing they are about to do elsewhere is written in the log. */
  async isAdmin(session: unknown, what?: string, need: 'mod' | 'admin' = 'admin'): Promise<boolean> { return !!(await this.book.admin(session, Date.now(), what, need)) }

  /** Everything the admin panel does to accounts, bans and settings. Null when the session is not an admin's. */
  async adminDo(session: unknown, op: string, arg: { id?: string; q?: string; hours?: unknown; n?: unknown; username?: unknown; password?: unknown; role?: unknown; action?: unknown; value?: unknown; why?: unknown; status?: unknown; ids?: string[] }): Promise<AdminAnswer | null> {
    const now = Date.now(), by = await this.book.admin(session, now, undefined, MOD_OPS.has(op) ? 'mod' : 'admin')
    if (!by) return null
    switch (op) {
      case 'counts': return { counts: this.book.counts(now), status: this.book.settings(), me: by.username, role: by.role }
      case 'list': return { accounts: this.book.list(arg.q) }
      case 'create': return this.book.create(by, arg.username, arg.password, arg.role, now)
      case 'progress': { const data = await this.book.progressOf(arg.id ?? ''); return data ? { ok: true, data } : { ok: false, why: 'no such account' } }
      case 'change': return this.book.change(by, arg.id ?? '', arg.action, arg.value, now)
      case 'ban': return this.book.ban(by, arg.id, arg.why, now, arg.hours)
      case 'unban': return this.book.unban(by, arg.id ?? '', now)
      case 'bans': return { bans: this.book.bans(now), mutes: this.book.mutes(now) }
      case 'mute': return this.book.mute(by, arg.id, arg.why, now, arg.hours)
      case 'unmute': return this.book.unmute(by, arg.id ?? '', now)
      case 'reports': return { reports: this.book.reportList() }
      case 'settle': return this.book.settle(by, arg.n, arg.why, now)
      case 'ledger': return { ledger: this.book.ledger(arg.id ?? '') }
      case 'balance': return balanceRows(this.book.settings().balance)
      case 'setBalance': {
        const row = arg.value as { group?: unknown; id?: unknown; values?: unknown } | undefined
        return this.book.setBalance(by, row?.group, row?.id, row?.values, now)
      }
      case 'status': return { status: this.book.setStatus(by, arg.status, now) }
      case 'audit': return { audit: this.book.audit() }
      case 'daily': return { daily: this.book.daily() }
      case 'export': return { export: this.book.exportAll(by, now) }
      case 'names': return { names: this.book.names(arg.ids ?? []) }
      default: return { ok: false, why: 'no such action' }
    }
  }
}

/** what a moderator may ask of the accounts; everything else is an admin's */
const MOD_OPS = new Set(['counts', 'list', 'ban', 'unban', 'bans', 'audit', 'names', 'ledger', 'mute', 'unmute', 'reports', 'settle', 'daily'])

export type AdminAnswer =
  | { counts: ReturnType<AccountBook['counts']>; status: Settings; me: string; role: Role }
  | { accounts: ReturnType<AccountBook['list']> }
  | { ok: true; account?: AccountView; data?: Progress; until?: number }
  | { ok: false; why: string }
  | { bans: (Ban & { username?: string })[]; mutes: (Mute & { username?: string })[] }
  | { reports: Report[] }
  | { ledger: BankLine[] }
  | { status: Settings }
  | { audit: AuditLine[] }
  | { daily: ReturnType<AccountBook['daily']> }
  | { export: ReturnType<AccountBook['exportAll']> }
  | ReturnType<typeof balanceRows>
  | { names: Record<string, string> }
