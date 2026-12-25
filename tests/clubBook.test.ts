import { beforeEach, describe, expect, it } from 'vitest'
import { CHALLENGE_KEPT_MS, MAX_INVITES } from '../src/shared/clubs'

// The clubs' book speaks SQL to the record books' storage. Here it speaks to Node's own SQLite, kept behind the two calls it uses.
// Both are loaded by a path the type checker does not follow: the book's file is written against the server's types, not the tests'.
const sqlite = 'node:sqlite', bookFile = '../src/server/clubBook'
const { DatabaseSync } = await import(/* @vite-ignore */ sqlite)
const { ClubBook, CLUB_TABLES } = await import(/* @vite-ignore */ bookFile)

const DAY = 86_400_000
const pid = (n: number) => n.toString(16).padStart(16, '0')
type Answer = { status: number; body: Record<string, any> }

let db: any, book: any
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(CLUB_TABLES)
  db.exec('CREATE TABLE players (id TEXT PRIMARY KEY, name TEXT, rating REAL, rd REAL, ranked INTEGER, tier TEXT, played INTEGER, won INTEGER)')
  const sql = { exec: (q: string, ...binds: unknown[]) => { const rows = db.prepare(q).all(...binds); return { toArray: () => rows, one: () => rows[0] } } }
  book = new ClubBook(sql, (fn: () => unknown) => fn())
})

async function ask(op: string, who: number, club = '', body: object = {}): Promise<Answer> {
  const url = new URL(`https://records/club/${op}?who=${pid(who)}&club=${club}`)
  const res: Response = await book.handle(new Request(url, { method: 'POST', body: JSON.stringify(body) }), url)
  return { status: res.status, body: (await res.json()) as Record<string, any> }
}
/** a new club owned by player `owner`; its id */
async function club(owner: number, n = owner): Promise<string> {
  const got = await ask('create', owner, '', { name: `Club ${n}`, tag: `C${n}`, colour: 1, join: 'open' })
  expect(got.status).toBe(200)
  return got.body.club.id
}
const known = (who: number) => db.prepare("INSERT INTO players (id, name, rating, rd, ranked, tier, played, won) VALUES (?, 'P', 1500, 350, 0, '', 0, 0)").run(pid(who))
const rows = (q: string, ...binds: unknown[]): any[] => db.prepare(q).all(...binds)

describe('an agreed club match', () => {
  it('is kept until its day has passed, however long ago it was asked for', async () => {
    const a = await club(1), b = await club(2), c = await club(3)
    await ask('challenge', 1, a, { to: b, size: 2 })
    await ask('challenge', 1, a, { to: c, size: 2 })
    const [dated, plain] = rows('SELECT id, b FROM club_challenges ORDER BY made, id').sort(x => (x.b === b ? -1 : 1))
    // both were made 31 days ago; the one with club 2 is agreed for two weeks from now
    db.prepare('UPDATE club_challenges SET made = ?').run(Date.now() - CHALLENGE_KEPT_MS - DAY)
    db.prepare("UPDATE club_challenges SET state = 'agreed', at = ? WHERE id = ?").run(Date.now() + 14 * DAY, dated.id)
    await ask('challenge', 2, b, { to: c, size: 3 })
    const left = rows('SELECT id FROM club_challenges').map(r => r.id)
    expect(left).toContain(dated.id)
    expect(left).not.toContain(plain.id)
  })
  it('goes a month after its day', async () => {
    const a = await club(1), b = await club(2), c = await club(3)
    await ask('challenge', 1, a, { to: b, size: 2 })
    db.prepare("UPDATE club_challenges SET state = 'agreed', made = ?, at = ?").run(Date.now() - 3 * CHALLENGE_KEPT_MS, Date.now() - CHALLENGE_KEPT_MS - DAY)
    await ask('challenge', 2, b, { to: c, size: 3 })
    expect(rows('SELECT b FROM club_challenges').map(r => r.b)).toEqual([c])
  })
  it('can be called off by an officer of either club, and the two may then agree another', async () => {
    const a = await club(1), b = await club(2)
    await ask('join', 3, b)
    await ask('challenge', 1, a, { to: b, size: 4 })
    const id = rows('SELECT id FROM club_challenges')[0].id
    expect((await ask('chanswer', 2, b, { challenge: id, accept: true })).status).toBe(200)
    expect((await ask('chwithdraw', 3, b, { challenge: id })).status).toBe(403)
    expect((await ask('chwithdraw', 2, b, { challenge: id })).status).toBe(200)
    expect(rows('SELECT id FROM club_challenges')).toHaveLength(0)
    expect((await ask('challenge', 1, a, { to: b, size: 2 })).status).toBe(200)
  })
  it('leaves an unanswered challenge to the club that sent it', async () => {
    const a = await club(1), b = await club(2)
    await ask('challenge', 1, a, { to: b, size: 4 })
    const id = rows('SELECT id FROM club_challenges')[0].id
    expect((await ask('chwithdraw', 2, b, { challenge: id })).status).toBe(404)
    expect((await ask('chwithdraw', 1, a, { challenge: id })).status).toBe(200)
  })
})

describe('what strangers can pile up in front of someone', () => {
  it('stops at twenty invitations for one player', async () => {
    known(999)
    for (let n = 1; n <= MAX_INVITES; n++) expect((await ask('invite', n, await club(n), { target: pid(999) })).status).toBe(200)
    const last = await club(MAX_INVITES + 1)
    expect((await ask('invite', MAX_INVITES + 1, last, { target: pid(999) })).status).toBe(409)
    expect(book.invitesOf(pid(999))).toHaveLength(MAX_INVITES)
    // one refused makes room for another
    await ask('refuse', 999, book.invitesOf(pid(999))[0].id)
    expect((await ask('invite', MAX_INVITES + 1, last, { target: pid(999) })).status).toBe(200)
  })
  it('stops at twenty challenges waiting on one club', async () => {
    const target = await club(500)
    for (let n = 1; n <= 20; n++) expect((await ask('challenge', n, await club(n), { to: target, size: 2 })).status).toBe(200)
    expect((await ask('challenge', 21, await club(21), { to: target, size: 2 })).status).toBe(409)
  })
})

describe('erasing a player', () => {
  it('takes what they wrote off the board', async () => {
    const a = await club(1)
    await ask('join', 2, a)
    await ask('post', 2, a, { text: 'call me on 555 0100' })
    await ask('post', 1, a, { text: 'welcome' })
    book.forget(pid(2))
    expect(rows('SELECT text FROM club_posts').map(r => r.text)).toEqual(['welcome'])
  })
})
