import { beforeEach, describe, expect, it } from 'vitest'
import { SESSION_MS, cleanProgress, MAX_PROGRESS_CHARS } from '../src/shared/account'
import { AccountBook, type Account } from '../src/server/accountBook'

const MASTER = 'the-deployment-secret'
let kept: Map<string, unknown>
let book: AccountBook
let boss: Account
let now: number

const store = () => ({ get: async (k: string) => kept.get(k), put: (k: string, v: unknown) => { kept.set(k, structuredClone(v)) }, delete: (k: string) => { kept.delete(k) } })
const reopen = () => new AccountBook(store(), [...kept].filter(([k]) => !k.startsWith('d:')))
async function loggedIn(name: string, password: string) {
  const got = await book.login(name, password, now)
  if (!got.ok) throw new Error(`could not log in: ${got.why}`)
  return got
}

beforeEach(async () => {
  kept = new Map(); now = 1_000_000
  book = new AccountBook(store())
  const first = await book.login('admin', MASTER, now, MASTER)
  if (!first.ok) throw new Error('no admin')
  boss = (await book.admin(first.session, now))!
})

describe('logging in', () => {
  it('makes the built-in admin from the deployment secret, and only from a long enough one', async () => {
    expect(boss.role).toBe('admin')
    const bare = new AccountBook(store())
    expect((await bare.login('admin', 'short', now, 'short')).ok).toBe(false)
    expect((await bare.login('admin', MASTER, now)).ok).toBe(false)
    expect((await bare.login('admin', 'not-the-secret-at-all', now, MASTER)).ok).toBe(false)
  })
  it('has no way to sign up: an unknown name is simply wrong', async () => {
    expect(await book.login('nobody', 'whatever1', now)).toEqual({ ok: false, why: 'wrong' })
  })
  it('lets in an account an admin made, whatever the case of its name, and nobody with a wrong password', async () => {
    expect((await book.create(boss, 'Dana', 'pass-123', 'user', now)).ok).toBe(true)
    const got = await loggedIn('dana', 'pass-123')
    expect(got.account).toMatchObject({ username: 'Dana', role: 'user', bank: 0 })
    expect(got.fresh).toBe(true)
    expect(got.session).toHaveLength(64)
    expect(await book.login('Dana', 'pass-124', now)).toEqual({ ok: false, why: 'wrong' })
    expect(await book.admin(got.session, now)).toBeNull()
  })
  it('refuses a bad username, a short password and a name already taken', async () => {
    expect(await book.create(boss, 'a b', 'pass-123', 'user', now)).toEqual({ ok: false, why: 'bad username' })
    expect(await book.create(boss, 'dana', '123', 'user', now)).toEqual({ ok: false, why: 'short' })
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    expect(await book.create(boss, 'DANA', 'pass-123', 'user', now)).toEqual({ ok: false, why: 'taken' })
  })
  it('never stores a password, or a session, as it was given', async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    const got = await loggedIn('dana', 'pass-123')
    const all = JSON.stringify([...kept])
    expect(all).not.toContain('pass-123')
    expect(all).not.toContain(MASTER)
    expect(all).not.toContain(got.session)
  })
  it('locks an account for a while after many wrong passwords', async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    for (let i = 0; i < 8; i++) await book.login('dana', 'nope-nope', now)
    expect(await book.login('dana', 'pass-123', now)).toEqual({ ok: false, why: 'locked' })
    now += 16 * 60_000
    expect((await book.login('dana', 'pass-123', now)).ok).toBe(true)
  })
  it('ends a session when its time is up, and survives the book being opened again', async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    const got = await loggedIn('dana', 'pass-123')
    book = reopen()
    expect((await book.who(got.session, now + SESSION_MS - 1))?.username).toBe('dana')
    expect(await book.who(got.session, now + SESSION_MS)).toBeNull()
    expect(await book.who('x'.repeat(64), now)).toBeNull()
  })
})

describe('an account', () => {
  let session: string, id: string
  beforeEach(async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    const got = await loggedIn('dana', 'pass-123')
    session = got.session; id = got.account.id
  })
  it('keeps its progress and gives it back at the next login', async () => {
    expect(await book.saveProgress(session, { name: 'Dana', medals: '["first-win"]', junk: 'x', campaign: 5 }, now)).toEqual({ ok: true })
    const again = await loggedIn('dana', 'pass-123')
    expect(again.data).toEqual({ name: 'Dana', medals: '["first-win"]' })
    expect(again.fresh).toBe(false)
    expect((await book.saveProgress('y'.repeat(64), { name: 'x' }, now)).ok).toBe(false)
    expect(cleanProgress({ maps: 'x'.repeat(MAX_PROGRESS_CHARS + 1) })).toBeNull()
  })
  it('changes its own password with the old one, and logs its other devices out', async () => {
    const other = (await loggedIn('dana', 'pass-123')).session
    expect(await book.changePassword(session, 'wrong-one', 'new-pass-1', now)).toEqual({ ok: false, why: 'wrong' })
    expect(await book.changePassword(session, 'pass-123', 'new', now)).toEqual({ ok: false, why: 'short' })
    expect(await book.changePassword(session, 'pass-123', 'new-pass-1', now)).toEqual({ ok: true })
    expect(await book.who(session, now)).not.toBeNull()
    expect(await book.who(other, now)).toBeNull()
    expect((await book.login('dana', 'pass-123', now)).ok).toBe(false)
    expect((await book.login('dana', 'new-pass-1', now)).ok).toBe(true)
  })
  it('is paid by rooms, and its bank never goes below nothing', async () => {
    book.pay([{ id, delta: 700 }, { id: 'ffffffffffffffff', delta: 50 }])
    expect((await book.who(session, now))!.bank).toBe(700)
    book.pay([{ id, delta: -5000 }])
    expect((await book.who(session, now))!.bank).toBe(0)
  })
  it('joins a room as itself with its bank; a guest joins as their browser key', async () => {
    book.pay([{ id, delta: 900 }])
    expect(await book.admit(session, 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: true, id, bank: 900 })
    expect(await book.admit(null, 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: true, id: 'aaaaaaaaaaaaaaaa' })
    expect(await book.admit('z'.repeat(64), 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: false, why: 'session' })
  })
})

describe('what an admin can do', () => {
  let session: string, id: string
  beforeEach(async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    const got = await loggedIn('dana', 'pass-123')
    session = got.session; id = got.account.id
  })
  it('resets a password, which logs the account out everywhere', async () => {
    expect(await book.change(boss, id, 'password', 'fresh-pass', now)).toEqual({ ok: true })
    expect(await book.who(session, now)).toBeNull()
    expect((await book.login('dana', 'fresh-pass', now)).ok).toBe(true)
  })
  it('switches an account off and on, sets its bank and its role', async () => {
    await book.change(boss, id, 'disable', null, now)
    expect(await book.who(session, now)).toBeNull()
    expect(await book.login('dana', 'pass-123', now)).toEqual({ ok: false, why: 'disabled' })
    await book.change(boss, id, 'enable', null, now)
    expect(await book.change(boss, id, 'bank', 2500.4, now)).toEqual({ ok: true })
    expect(await book.change(boss, id, 'bank', 'lots', now)).toEqual({ ok: false, why: 'not a number' })
    await book.change(boss, id, 'role', 'admin', now)
    expect(book.list('dan')[0]).toMatchObject({ username: 'dana', bank: 2500, role: 'admin', disabled: false })
  })
  it('never loses its last admin', async () => {
    expect(await book.change(boss, boss.id, 'delete', null, now)).toEqual({ ok: false, why: 'last admin' })
    expect(await book.change(boss, boss.id, 'disable', null, now)).toEqual({ ok: false, why: 'last admin' })
    expect(await book.change(boss, boss.id, 'role', 'user', now)).toEqual({ ok: false, why: 'last admin' })
    await book.change(boss, id, 'role', 'admin', now)
    expect(await book.change(boss, boss.id, 'role', 'user', now)).toEqual({ ok: true })
  })
  it('deletes an account with everything it saved', async () => {
    await book.saveProgress(session, { name: 'Dana' }, now)
    expect(await book.change(boss, id, 'delete', null, now)).toEqual({ ok: true })
    expect([...kept.keys()].filter(k => k.includes(id))).toEqual([])
    expect(await book.who(session, now)).toBeNull()
    expect(await book.login('dana', 'pass-123', now)).toEqual({ ok: false, why: 'wrong' })
  })
  it('bans an account or a guest, and lifts the ban', async () => {
    expect(book.ban(boss, id, 'rude', now)).toEqual({ ok: true })
    expect(book.ban(boss, 'aaaaaaaaaaaaaaaa', '', now)).toEqual({ ok: true })
    expect(book.ban(boss, boss.id, '', now)).toEqual({ ok: false, why: 'that is you' })
    expect(await book.admit(null, 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: false, why: 'banned' })
    const again = await loggedIn('dana', 'pass-123')
    expect(await book.admit(again.session, 'bbbbbbbbbbbbbbbb', now)).toEqual({ ok: false, why: 'banned' })
    expect(await book.identify(again.session, 'bbbbbbbbbbbbbbbb', now)).toBe('')
    expect(book.bans().map(b => b.username ?? b.id).sort()).toEqual(['aaaaaaaaaaaaaaaa', 'dana'])
    book.unban(boss, id, now)
    expect((await book.admit(again.session, 'bbbbbbbbbbbbbbbb', now)).ok).toBe(true)
  })
  it('can shut guests out, which leaves logged-in players alone', async () => {
    book.setStatus(boss, { guests: false, notice: '  Back at nine\n', rooms: false, other: 1 }, now)
    expect(book.getStatus()).toEqual({ notice: 'Back at nine', guests: false, rooms: false })
    expect(await book.admit(null, 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: false, why: 'login' })
    expect((await book.admit(session, 'aaaaaaaaaaaaaaaa', now)).ok).toBe(true)
    expect(reopen().getStatus().guests).toBe(false)
  })
  it('writes down what was done, newest first, and says nothing to anyone who is not an admin', async () => {
    await book.change(boss, id, 'bank', 100, now)
    expect(book.audit()[0]).toMatchObject({ by: 'admin', what: 'set bank to 100 for dana' })
    expect(await book.admin(session, now, 'tried something')).toBeNull()
    expect(book.audit().some(l => l.what === 'tried something')).toBe(false)
    expect(book.counts(now)).toMatchObject({ accounts: 2, admins: 1, bank: 100 })
    expect(book.names([id, 'aaaaaaaaaaaaaaaa'])).toEqual({ [id]: 'dana' })
  })
})
