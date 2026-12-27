import { beforeEach, describe, expect, it } from 'vitest'
import { SESSION_MS, cleanProgress, MAX_PROGRESS_CHARS } from '../src/shared/account'
import { AccountBook, type Account } from '../src/server/accountBook'
import { balanceRows, gearEffect, mapDef, modeRewards, modeSetup, tankDef, weaponDef } from '../src/shared/balance'
import { botProfile } from '../src/shared/botProfiles'

const MASTER = 'the-deployment-secret-long'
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

it('persists bot settings per difficulty and rejects invalid probabilities and switches', () => {
  const easy = balanceRows().bots.find(bot => bot.id === 'easy')!
  const values = Object.fromEntries(easy.fields.map(f => [f.key, f.current]))
  expect(book.setBalance(boss, 'bots', 'easy', { ...values, initialError: 2.5, budget: 40, buyShells: 0 }, now).ok).toBe(true)
  expect(book.setBalance(boss, 'bots', 'easy', { ...values, budget: 120 }, now).ok).toBe(false)
  expect(book.setBalance(boss, 'bots', 'easy', { ...values, buyShields: 2 }, now).ok).toBe(false)
  const saved = reopen().settings().balance?.bots
  expect(botProfile(1, saved)).toMatchObject({ initialError: 2.5, budget: 40, buyShells: 0 })
  expect(botProfile(2, saved)).toEqual(botProfile(2))
  expect(book.setBalance(boss, 'bots', 'easy', null, now).ok).toBe(true)
  expect(botProfile(1, reopen().settings().balance?.bots)).toEqual(botProfile(1))
})

it('persists, validates and resets balance without changing earlier room settings', () => {
  const values = { price: 105, pack: 4, dmg: 65, blast: 15, dig: 7 }
  expect(book.setBalance(boss, 'weapons', 'heavy', values, now).ok).toBe(true)
  const firstRoom = reopen().settings().balance
  expect(weaponDef('heavy', firstRoom)).toMatchObject(values)
  expect(book.setBalance(boss, 'weapons', 'heavy', { ...values, pack: 0 }, now).ok).toBe(false)
  expect(weaponDef('heavy', reopen().settings().balance)).toMatchObject(values)
  expect(book.setBalance(boss, 'weapons', 'heavy', null, now).ok).toBe(true)
  expect(weaponDef('heavy', reopen().settings().balance)).toEqual(weaponDef('heavy'))
  expect(weaponDef('heavy', firstRoom)).toMatchObject(values)
})

it('stores and resets gear settings and shows the configured effect in its description', () => {
  const values = { price: 175, pack: 3, points: 25, threshold: 30 }
  expect(book.setBalance(boss, 'gear', 'repair', values, now).ok).toBe(true)
  const saved = reopen().settings().balance
  expect(gearEffect('repair', 'threshold', saved)).toBe(30)
  expect(balanceRows(saved).gear.find(row => row.id === 'repair')?.description).toContain('25 hull')
  expect(book.setBalance(boss, 'gear', 'repair', { ...values, pack: 0 }, now).ok).toBe(false)
  expect(book.setBalance(boss, 'gear', 'repair', null, now).ok).toBe(true)
  expect(gearEffect('repair', 'points', reopen().settings().balance)).toBe(40)
})

it('validates tank settings and persists them under a stable tank ID', () => {
  const values = { hp: 140, fuel: 22, shield: 13, chutes: 2, mend: 3 }
  expect(book.setBalance(boss, 'tanks', 'wedge', values, now).ok).toBe(true)
  expect(book.setBalance(boss, 'tanks', 'wedge', { ...values, hp: 0 }, now).ok).toBe(false)
  expect(book.setBalance(boss, 'tanks', 'unknown', values, now).ok).toBe(false)
  const saved = reopen().settings().balance
  expect(tankDef(0, saved)).toMatchObject(values)
  expect(balanceRows(saved).tanks[0].description).toContain('140 hull, 22 fuel')
  expect(book.setBalance(boss, 'tanks', 'wedge', null, now).ok).toBe(true)
  expect(tankDef(0, reopen().settings().balance)).toEqual(tankDef(0))
})

it('validates, saves and resets physics for each built-in map', () => {
  const values = { gravity: 22.5, windMax: 0, windGust: 2.2 }
  expect(book.setBalance(boss, 'maps', 'canyon', values, now).ok).toBe(true)
  expect(book.setBalance(boss, 'maps', 'canyon', { ...values, gravity: 0 }, now).ok).toBe(false)
  expect(book.setBalance(boss, 'maps', 'custom', values, now).ok).toBe(false)
  const saved = reopen().settings().balance
  expect(mapDef('canyon', saved)).toEqual(values)
  expect(mapDef('hills', saved)).toEqual(mapDef('hills'))
  expect(book.setBalance(boss, 'maps', 'canyon', null, now).ok).toBe(true)
  expect(mapDef('canyon', reopen().settings().balance)).toEqual(mapDef('canyon'))
})

it('treats blank mode setup fields as inherited and saves explicit zero cash', () => {
  const hill = balanceRows().modes.find(row => row.id === 'hill')!
  const values = Object.fromEntries(hill.fields.map(f => [f.key, f.current]))
  expect(book.setBalance(boss, 'modes', 'hill', { ...values, rounds: 5, cash: 0, hillScore: 42 }, now).ok).toBe(true)
  expect(book.setBalance(boss, 'modes', 'hill', { ...values, turnSecs: 2 }, now).ok).toBe(false)
  const saved = reopen().settings().balance
  expect(modeSetup('hill', saved)).toEqual({ rounds: 5, turnSecs: undefined, cash: 0 })
  expect(modeRewards('hill', saved).hillScore).toBe(42)
  expect(modeRewards('classic', saved)).toEqual(modeRewards())
  expect(book.setBalance(boss, 'modes', 'hill', null, now).ok).toBe(true)
  expect(modeSetup('hill', reopen().settings().balance)).toEqual(modeSetup())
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
    for (let i = 0; i < 8; i++) await book.login('dana', 'nope-nope', now, undefined, '1.2.3.4')
    expect(await book.login('dana', 'pass-123', now, undefined, '1.2.3.4')).toEqual({ ok: false, why: 'locked' })
    // only for the address that did the guessing: the owner, somewhere else, is not locked out
    expect((await book.login('dana', 'pass-123', now, undefined, '5.6.7.8')).ok).toBe(true)
    now += 16 * 60_000
    expect((await book.login('dana', 'pass-123', now, undefined, '1.2.3.4')).ok).toBe(true)
  })
  it('counts tries that arrive together, and treats a name that does not exist just like one that does', async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    const all = await Promise.all(Array.from({ length: 20 }, () => book.login('dana', 'nope-nope', now, undefined, '1.2.3.4')))
    expect(all.filter(r => !r.ok && r.why === 'wrong')).toHaveLength(8)
    const ghost = await Promise.all(Array.from({ length: 20 }, () => book.login('ghost', 'nope-nope', now, undefined, '1.2.3.4')))
    expect(ghost.map(r => !r.ok && r.why)).toEqual(all.map(r => !r.ok && r.why))
  })
  it('gives strangers two tries at a name guessed at from many addresses, and never turns the right password away', async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    expect((await book.login('dana', 'pass-123', now, undefined, '7.7.7.7')).ok).toBe(true)
    for (let i = 0; i < 8; i++) for (let k = 0; k < 5; k++) await book.login('dana', 'nope-nope', now, undefined, `10.0.0.${i}`)
    expect((await book.login('dana', 'pass-123', now, undefined, '10.0.1.1')).ok).toBe(true)
    expect((await book.login('dana', 'pass-123', now, undefined, '7.7.7.7')).ok).toBe(true)
    expect((await book.login('admin', MASTER, now, MASTER, '10.0.1.2')).ok).toBe(true)
    const guesses = []
    for (let k = 0; k < 4; k++) guesses.push(await book.login('dana', 'nope-nope', now, undefined, '10.0.2.2'))
    expect(guesses.map(r => !r.ok && r.why)).toEqual(['wrong', 'wrong', 'locked', 'locked'])
    // the flood goes on from ever more addresses: their shared allowance runs out, and then only a known address or the secret gets in
    for (let i = 0; i < 25; i++) for (let k = 0; k < 2; k++) await book.login('dana', 'nope-nope', now, undefined, `10.0.3.${i}`)
    expect(await book.login('dana', 'pass-123', now, undefined, '10.0.4.1')).toEqual({ ok: false, why: 'locked' })
    expect((await book.login('dana', 'pass-123', now, undefined, '7.7.7.7')).ok).toBe(true)
    expect((await book.login('admin', MASTER, now, MASTER, '10.0.4.2')).ok).toBe(true)
  })
  it('counts an IPv6 customer as one address, whichever /64 they guess from', async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    for (let i = 0; i < 8; i++) await book.login('dana', 'nope-nope', now, undefined, `2001:db8:1:${i}`)
    expect(await book.login('dana', 'pass-123', now, undefined, '2001:db8:1:99')).toEqual({ ok: false, why: 'locked' })
  })
  it('keeps nothing of the deployment secret: a changed secret shuts the old one out at once, and guesses at it are counted too', async () => {
    expect((await book.login('admin', MASTER, now, 'another-secret-of-good-length')).ok).toBe(false)
    expect((await book.login('admin', 'another-secret-of-good-length', now, 'another-secret-of-good-length')).ok).toBe(true)
    for (let i = 0; i < 8; i++) await book.login('admin', 'guess-' + i, now, MASTER, '9.9.9.9')
    expect(await book.login('admin', MASTER, now, MASTER, '9.9.9.9')).toEqual({ ok: false, why: 'locked' })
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
    book.pay([{ id, delta: 700 }, { id: 'ffffffffffffffff', delta: 50 }], 'm1', true, now)
    expect((await book.who(session, now))!.bank).toBe(700)
    book.pay([{ id, delta: -5000 }], 'm2', true, now)
    expect((await book.who(session, now))!.bank).toBe(0)
  })
  it('cannot be made richer by a match that takes it below nothing and then wins it back', async () => {
    book.pay([{ id, delta: 100 }], 'm0', true, now)
    book.pay([{ id, delta: 0, stake: 1500 }], 'm1', false, now)
    book.pay([{ id, delta: -1400 }], 'm1', false, now)
    expect((await book.who(session, now))!.bank).toBe(0)
    book.pay([{ id, delta: 1400 }], 'm1', false, now)
    expect((await book.who(session, now))!.bank).toBe(100)
    book.pay([{ id, delta: -1400 }], 'm1', true, now)
    // the match is over: what it took below nothing is not carried into the next
    book.pay([{ id, delta: 300 }], 'm2', true, now)
    expect((await book.who(session, now))!.bank).toBe(300)
  })
  it('sets a bank aside when a room starts, so two rooms starting together cannot both have it', async () => {
    book.pay([{ id, delta: 4000 }], 'm0', true, now)
    expect(book.reserve('ROOMA', [id, 'aaaaaaaaaaaaaaaa'], now)).toEqual({ bank: { [id]: 4000 }, out: [] })
    expect(book.reserve('ROOMB', [id], now).bank).toEqual({ [id]: 0 })
    // the first room did not start after all
    book.release('ROOMA', [id])
    book.release('ROOMB', [id])
    expect(book.reserve('ROOMB', [id], now).bank).toEqual({ [id]: 4000 })
    // the same room starting again is the same hold, not a second one
    expect(book.reserve('ROOMB', [id], now).bank).toEqual({ [id]: 4000 })
  })
  it('keeps every hold of a match still being played, and brings nothing to a fifth', async () => {
    book.pay([{ id, delta: 4000 }], 'm0', true, now)
    for (const room of ['R1', 'R2', 'R3', 'R4', 'R5', 'R6']) book.pay([{ id, delta: 0, stake: 500 }], room, false, now)
    expect(book.reserve('R7', [id], now).bank).toEqual({ [id]: 0 })
    // what the first match takes below nothing is still remembered, however many came after it
    book.pay([{ id, delta: -4500 }], 'R1', false, now)
    book.pay([{ id, delta: 4500 }], 'R1', true, now)
    expect((await book.who(session, now))!.bank).toBe(4000)
  })
  it('says at the start who may not play', async () => {
    book.ban(boss, 'aaaaaaaaaaaaaaaa', '', now)
    expect(book.reserve('ROOMA', [id, 'aaaaaaaaaaaaaaaa'], now).out).toEqual(['aaaaaaaaaaaaaaaa'])
  })
  it('cannot bring the same money into two matches at once', async () => {
    book.pay([{ id, delta: 4000 }], 'm0', true, now)
    book.pay([{ id, delta: 0, stake: 4000 }], 'm1', false, now)
    expect(await book.admit(session, 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: true, id, bank: 0 })
    book.pay([{ id, delta: 500 }], 'm1', true, now)
    expect(await book.admit(session, 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: true, id, bank: 4500 })
    // a match that is never heard from again lets go of the money after a while
    book.pay([{ id, delta: 0, stake: 4500 }], 'm2', false, now)
    expect((await book.admit(session, 'aaaaaaaaaaaaaaaa', now + 4 * 3600_000) as { bank: number }).bank).toBe(4500)
  })
  it('joins a room as itself with its bank; a guest joins as their browser key', async () => {
    book.pay([{ id, delta: 900 }], 'm0', true, now)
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
  it('keeps a history of each bank, one line for what a match did and one for what an admin set', async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    const id = book.list('dana')[0].id
    await book.change(boss, id, 'bank', 1000, now)
    book.pay([{ id, delta: 300 }], 'ROOMA', false, now + 1)
    book.pay([{ id, delta: -100 }], 'ROOMA', true, now + 2)
    expect(book.ledger(id)).toEqual([{ at: now + 2, delta: 200, bank: 1200, why: 'room ROOMA' }, { at: now, delta: 1000, bank: 1000, why: 'set by admin' }])
    await book.change(boss, id, 'delete', null, now)
    expect(book.ledger(id)).toEqual([])
  })
  it('asks the owner for a password of their own after an admin gave one out', async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    const dana = await loggedIn('dana', 'pass-123')
    expect(dana.account.mustChange).toBe(true)
    await book.changePassword(dana.session, 'pass-123', 'my-own-one', now)
    expect((await book.who(dana.session, now))!.mustChange).toBeUndefined()
    await book.change(boss, dana.account.id, 'password', 'reset-456', now)
    expect(book.list('dana')[0].mustChange).toBe(true)
  })
  it('ends a timed ban by itself and tells the player how long and why', async () => {
    book.ban(boss, 'aaaaaaaaaaaaaaaa', 'rude', now, 24)
    expect(await book.admit(null, 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: false, why: 'banned', until: now + 86_400_000, note: 'rude' })
    expect(book.bans(now).map(b => b.id)).toEqual(['aaaaaaaaaaaaaaaa'])
    expect(await book.admit(null, 'aaaaaaaaaaaaaaaa', now + 86_400_001)).toEqual({ ok: true, id: 'aaaaaaaaaaaaaaaa' })
    expect(book.bans(now + 86_400_001)).toEqual([])
  })
  it('mutes for a while: the player gets in, and the room is told until when', async () => {
    expect(book.mute(boss, 'aaaaaaaaaaaaaaaa', 'spam', now, 1)).toEqual({ ok: true, until: now + 3600_000 })
    expect(await book.admit(null, 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: true, id: 'aaaaaaaaaaaaaaaa', muted: now + 3600_000 })
    expect(await book.admit(null, 'aaaaaaaaaaaaaaaa', now + 3600_001)).toEqual({ ok: true, id: 'aaaaaaaaaaaaaaaa' })
    expect(book.mute(boss, 'bbbbbbbbbbbbbbbb', '', now).ok && book.mutes(now).length).toBe(1)
    expect(book.unmute(boss, 'bbbbbbbbbbbbbbbb', now)).toEqual({ ok: true })
    expect(book.mute(boss, boss.id, '', now)).toEqual({ ok: false, why: 'that is you' })
    // a mute on a moderator is an admin's to lift, not the moderator's own
    await book.create(boss, 'mick', 'pass-123-long', 'mod', now)
    const mick = await loggedIn('mick', 'pass-123-long')
    await book.changePassword(mick.session, 'pass-123-long', 'mick-own-password', now)
    book.mute(boss, mick.account.id, '', now)
    expect(book.unmute((await book.admin(mick.session, now, undefined, 'mod'))!, mick.account.id, now)).toEqual({ ok: false, why: 'is staff' })
  })
  it('keeps reports, open ones first, and how each was settled', async () => {
    const r = { room: 'ABCDE', by: 'aaaaaaaaaaaaaaaa', byName: 'Ann', target: 'bbbbbbbbbbbbbbbb', targetName: 'Bob', reason: 'swearing', chat: ['Bob: !!!'] }
    book.report(r, now)
    book.report({ ...r, reason: 'again' }, now + 1)
    expect(book.counts(now).reports).toBe(2)
    expect(book.settle(boss, 1, 'muted', now + 2)).toEqual({ ok: true })
    expect(book.reportList().map(k => [k.n, k.done?.what])).toEqual([[2, undefined], [1, 'muted']])
    expect(book.settle(boss, 9, 'x', now)).toEqual({ ok: false, why: 'no such report' })
    // one person's open complaints are capped, and each report is stored on its own
    for (let i = 0; i < 9; i++) book.report({ ...r, reason: `more ${i}` }, now + 10 + i)
    expect(book.reportList().filter(k => !k.done)).toHaveLength(5)
    expect(reopen().reportList()).toHaveLength(6)
    // and guests, who can be anyone they like, share one allowance between them
    book.report({ ...r, room: 'OTHER', by: 'dddddddddddddddd', reason: 'quiet' }, now + 90)
    for (let i = 0; i < 40; i++) book.report({ ...r, by: i.toString(16).padStart(16, 'c'), reason: 'flood' }, now + 100 + i)
    expect(book.reportList().filter(k => !k.done)).toHaveLength(30)
    // one lone report from another room is not pushed out by the flood, and cannot push the flood's out either
    book.report({ ...r, room: 'THIRD', by: 'ffffffffffffffff', reason: 'late' }, now + 190)
    expect(book.reportList().some(k => k.room === 'THIRD')).toBe(false)
    for (let i = 0; i < 10; i++) book.report({ ...r, by: i.toString(16).padStart(16, 'e'), reason: 'flood' }, now + 200 + i)
    expect(book.reportList().some(k => k.room === 'OTHER')).toBe(true)
    // the newest are the ones kept
    expect(book.reportList()[0].by).toBe((9).toString(16).padStart(16, 'e'))
  })
  it('shows a notice only in its time, and stops new rooms when maintenance begins', async () => {
    book.setStatus(boss, { notice: 'Cup at six', noticeFrom: now + 1000, noticeUntil: now + 5000, closingAt: now + 3000 }, now)
    expect(book.getStatus(now)).toEqual({ notice: '', guests: true, rooms: true, closingAt: now + 3000 })
    expect(book.getStatus(now + 2000)).toMatchObject({ notice: 'Cup at six', rooms: true })
    expect(book.getStatus(now + 3000)).toMatchObject({ notice: 'Cup at six', rooms: false })
    expect(book.getStatus(now + 5000).notice).toBe('')
    // a moment no calendar holds is not taken
    expect(book.setStatus(boss, { closingAt: 9e15 }, now).closingAt).toBe(now + 3000)
    book.setStatus(boss, { closingAt: 0 }, now)
    expect(book.getStatus(now + 9000)).toEqual({ notice: '', guests: true, rooms: true })
  })
  it('holds every bank under the cap the operator sets, and starts rooms on the money they choose', async () => {
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    const id = book.list('dana')[0].id
    expect(book.setStatus(boss, { bankCap: 5000, cash: 4000 }, now)).toMatchObject({ bankCap: 5000, cash: 4000 })
    expect(book.setStatus(boss, { cash: 123 }, now).cash).toBe(4000)
    expect(book.setStatus(boss, { prices: 150 }, now).prices).toBe(150)
    expect(book.setStatus(boss, { prices: 5 }, now).prices).toBe(25)
    expect(reopen().settings().prices).toBe(25)
    expect(await book.change(boss, id, 'bank', 6000, now)).toEqual({ ok: false, why: 'over the cap' })
    await book.change(boss, id, 'bank', 4800, now)
    book.pay([{ id, delta: 900 }], 'ROOMA', true, now)
    expect(book.list('dana')[0].bank).toBe(5000)
  })
  it('counts logins and new accounts by day for the charts', async () => {
    const today = new Date(now).toISOString().slice(0, 10), before = book.daily()[today]
    await book.create(boss, 'erin', 'pass-123', 'user', now)
    await loggedIn('erin', 'pass-123')
    expect(book.daily()[today]).toEqual({ logins: before.logins + 1, accounts: before.accounts + 1 })
    expect(reopen().daily()[today].logins).toBe(before.logins + 1)
  })
  it('exports everything but the secrets, and says so in the log', async () => {
    await book.create(boss, 'erin', 'pass-123', 'user', now)
    await book.change(boss, book.list('erin')[0].id, 'bank', 700, now)
    const out = book.exportAll(boss, now), text = JSON.stringify(out)
    expect(out.accounts.map(a => a.username)).toContain('erin')
    expect(out.bank[0]).toMatchObject({ username: 'erin', delta: 700, bank: 700 })
    expect(text).not.toMatch(/"hash"|"salt"|"nets"|"session"/)
    expect(book.audit()[0].what).toBe('exported the data')
  })
  it('adds funds to a bank, or takes them, and writes both in its history', async () => {
    await book.create(boss, 'erin', 'pass-123', 'user', now)
    const id = book.list('erin')[0].id
    expect(await book.change(boss, id, 'fund', 1500, now)).toEqual({ ok: true })
    expect(await book.change(boss, id, 'fund', -400, now + 1)).toEqual({ ok: true })
    expect(book.list('erin')[0].bank).toBe(1100)
    expect(book.ledger(id).map(l => [l.delta, l.bank, l.why])).toEqual([[-400, 1100, 'taken by admin'], [1500, 1500, 'added by admin']])
    expect(await book.change(boss, id, 'fund', -5000, now)).toEqual({ ok: true })
    expect(await book.change(boss, id, 'fund', -1, now)).toEqual({ ok: false, why: 'nothing to take' })
    expect(await book.change(boss, id, 'fund', 'lots', now)).toEqual({ ok: false, why: 'not a number' })
    book.setStatus(boss, { bankCap: 1000 }, now)
    await book.change(boss, id, 'fund', 5000, now)
    expect(book.list('erin')[0].bank).toBe(1000)
    expect(book.audit().some(l => l.what === 'added 1500 to the bank of erin')).toBe(true)
    // a cap lowered under what a bank holds: adding does nothing, and taking takes only what was asked
    book.setStatus(boss, { bankCap: 600 }, now)
    expect(await book.change(boss, id, 'fund', 50, now)).toEqual({ ok: false, why: 'over the cap' })
    expect(await book.change(boss, id, 'fund', -100, now)).toEqual({ ok: true })
    expect(book.list('erin')[0].bank).toBe(900)
  })
  it('lets a moderator keep order and nothing more', async () => {
    expect(await book.create(boss, 'mona', 'pass-123', 'mod', now)).toEqual({ ok: false, why: 'short' })
    await book.create(boss, 'mona', 'pass-123-long', 'mod', now)
    const mona = await loggedIn('mona', 'pass-123-long')
    // not with the password the admin handed out
    expect(await book.admin(mona.session, now, undefined, 'mod')).toBeNull()
    expect(await book.changePassword(mona.session, 'pass-123-long', 'pass-123-long', now)).toEqual({ ok: false, why: 'same' })
    await book.changePassword(mona.session, 'pass-123-long', 'mona-own-password', now)
    expect(await book.admin(mona.session, now)).toBeNull()
    const mod = (await book.admin(mona.session, now, undefined, 'mod'))!
    expect(mod.role).toBe('mod')
    await book.create(boss, 'dana', 'pass-123', 'user', now)
    await book.create(boss, 'mick', 'pass-123-long', 'mod', now)
    expect(book.ban(mod, book.list('dana')[0].id, '', now)).toEqual({ ok: true })
    expect(book.ban(mod, book.list('mick')[0].id, '', now)).toEqual({ ok: false, why: 'is staff' })
    expect(book.ban(boss, book.list('mick')[0].id, '', now)).toEqual({ ok: true })
    expect(book.unban(mod, book.list('mick')[0].id, now)).toEqual({ ok: false, why: 'is staff' })
    expect(book.unban(mod, book.list('dana')[0].id, now)).toEqual({ ok: true })
    expect(await book.create(boss, 'zed', 'pass-123', 'king', now)).toEqual({ ok: false, why: 'no such role' })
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
    expect(await book.create(boss, 'second', 'pass-123', 'admin', now)).toEqual({ ok: false, why: 'short' })
    await book.create(boss, 'second', 'pass-123-long', 'admin', now)
    expect(book.ban(boss, book.list('second')[0].id, '', now)).toEqual({ ok: false, why: 'is an admin' })
    expect(await book.admit(null, 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: false, why: 'banned' })
    // the ban ended their sessions, and while it stands they cannot log in for a new one
    expect(await book.who(session, now)).toBeNull()
    expect(await book.login('dana', 'pass-123', now)).toEqual({ ok: false, why: 'disabled' })
    expect(await book.identify(session, 'bbbbbbbbbbbbbbbb', now)).toBe('')
    expect(book.bans().map(b => b.username ?? b.id).sort()).toEqual(['aaaaaaaaaaaaaaaa', 'dana'])
    book.unban(boss, id, now)
    const again = await loggedIn('dana', 'pass-123')
    expect((await book.admit(again.session, 'bbbbbbbbbbbbbbbb', now)).ok).toBe(true)
  })
  it('can shut guests out, which leaves logged-in players alone', async () => {
    book.setStatus(boss, { guests: false, notice: '  Back at nine\n', rooms: false, other: 1 }, now)
    expect(book.getStatus(now)).toEqual({ notice: 'Back at nine', guests: false, rooms: false })
    expect(await book.admit(null, 'aaaaaaaaaaaaaaaa', now)).toEqual({ ok: false, why: 'login' })
    expect((await book.admit(session, 'aaaaaaaaaaaaaaaa', now)).ok).toBe(true)
    expect(reopen().getStatus(now).guests).toBe(false)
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
