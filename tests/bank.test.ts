import { beforeEach, describe, expect, it } from 'vitest'
import { SYSTEM, apply, bankOn, createMatch, priced, publicView, purchase, type Match } from '../src/shared/match'
import { WEAPONS } from '../src/shared/weapons'
import { resultOf } from '../src/shared/ranking'
import { RoomCore, type Live, type Saved } from '../src/server/core'
import { mergeProgress } from '../src/client/sync'

const ok = (m: Match, by: string, action: Parameters<typeof apply>[2]) => { const fx = apply(m, by, action, 1000); expect(fx.filter(e => e.e === 'reject')).toEqual([]) }
function lobby(): Match {
  const m = createMatch('ABCDE', 7)
  ok(m, SYSTEM, { a: 'join', id: 'a', name: 'Ann' })
  ok(m, SYSTEM, { a: 'join', id: 'b', name: 'Bob' })
  return m
}
const money = (m: Match, id: string) => m.players.find(p => p.id === id)!.money

describe('a bank in a match', () => {
  it('is only the room that says what an account holds', () => {
    const m = lobby()
    expect(apply(m, 'a', { a: 'bank', id: 'a', money: 99999 }, 1000)[0]).toMatchObject({ e: 'reject' })
    ok(m, SYSTEM, { a: 'bank', id: 'a', money: 5000 })
    expect(m.players[0].bank).toBe(5000)
  })
  it('comes into an ordinary match when it is more than the room gives, and makes that match unrated', () => {
    const m = lobby()
    ok(m, SYSTEM, { a: 'bank', id: 'a', money: 5000 })
    ok(m, 'a', { a: 'start' })
    expect(money(m, 'a')).toBe(5000)
    expect(money(m, 'b')).toBe(1500)
    expect(m.players[0].stake).toBe(5000)
    expect(m.players[1].stake).toBeUndefined()
    m.phase = 'over'
    expect(resultOf(m, 2000)!.ranked).toBe(false)
  })
  it('leaves a match rated when nobody brings more than the room gives', () => {
    const m = lobby()
    ok(m, SYSTEM, { a: 'bank', id: 'a', money: 300 })
    ok(m, 'a', { a: 'start' })
    expect(money(m, 'a')).toBe(1500)
    expect(m.players[0].stake).toBe(1500)
    m.phase = 'over'
    expect(resultOf(m, 2000)!.ranked).toBe(true)
  })
  it('stays out when the host says so, and out of the set matches', () => {
    const m = lobby()
    ok(m, SYSTEM, { a: 'bank', id: 'a', money: 5000 })
    ok(m, 'a', { a: 'config', config: { bank: false } })
    ok(m, 'a', { a: 'start' })
    expect(money(m, 'a')).toBe(1500)
    expect(m.players[0].stake).toBeUndefined()
    expect(m.banked).toBeUndefined()
    const base = createMatch('A', 1).config
    expect(bankOn(base)).toBe(true)
    for (const c of [{ daily: '2026-12-24' }, { campaign: 0 }, { mode: 'range' as const }, { mode: 'bare' as const }, { tournament: { code: 'A', round: 0, slot: 0 } }, { bank: false }]) expect(bankOn({ ...base, ...c })).toBe(false)
  })
  it('carries what was won or lost into the rematch', () => {
    const m = lobby()
    ok(m, SYSTEM, { a: 'bank', id: 'a', money: 5000 })
    ok(m, 'a', { a: 'start' })
    m.players[0].money = 5600
    m.phase = 'over'
    ok(m, 'a', { a: 'rematch' })
    expect(m.players[0]).toMatchObject({ bank: 5600, money: 1500 })
    expect(m.players[0].stake).toBeUndefined()
  })
})

describe('what the shop charges', () => {
  it('follows the percentage the room was made with, and never in a match for a public table or a cup', () => {
    const base = createMatch('ABCDE', 1).config
    expect(priced(base, 700)).toBe(700)
    expect(priced({ ...base, prices: 150 }, 700)).toBe(1050)
    expect(priced({ ...base, prices: 50 }, 5)).toBe(3)
    expect(priced({ ...base, prices: 150 }, 0)).toBe(0)
    expect(priced({ ...base, prices: 150, daily: '2026-12-24' }, 700)).toBe(700)
    expect(priced({ ...base, prices: 150, campaign: 0 }, 700)).toBe(700)
    expect(priced({ ...base, prices: 150, tournament: { code: 'X', round: 0, slot: 0 } }, 700)).toBe(700)
  })
  it('takes the room\'s price when something is bought, and gives the same back', () => {
    const m = createMatch('ABCDE', 1)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'Ann' }, 0)
    const p = m.players[0], full = WEAPONS.heavy.price, before = p.money
    expect(purchase(p, 'heavy', [], n => priced({ ...m.config, prices: 200 }, n))).toBe(true)
    expect(p.money).toBe(before - full * 2)
    expect(p.bought![p.bought!.length - 1]).toEqual({ item: 'heavy', price: full * 2 })
    p.money = full * 2 - 1
    expect(purchase(p, 'heavy', [], n => priced({ ...m.config, prices: 200 }, n))).toBe(false)
  })
})

describe('a room and the banks', () => {
  let paid: { changes: { id: string; delta: number; stake?: number }[]; match: string; final: boolean }[], lives: (Live | null)[], core: RoomCore, saved: Saved | null
  beforeEach(() => {
    paid = []; lives = []; saved = null
    core = new RoomCore({ send: () => {}, broadcast: () => {}, setAlarm: () => {}, save: s => { saved = s }, bank: (changes, match, final) => { paid.push({ changes, match, final }) }, track: l => { lives.push(l) } }, { match: createMatch('ABCDE', 42), emptySince: 0 })
    core.hello('a', 'Ann', 1000, 4000)
    core.hello('b', 'Bob', 1000)
  })
  it('knows the host starting a banked match from any other message, and takes what the accounts grant', () => {
    const start = JSON.stringify({ t: 'act', action: { a: 'start' } })
    expect(core.starting('a', start)).toEqual(['a', 'b'])
    expect(core.starting('b', start)).toBeNull()
    expect(core.starting('a', JSON.stringify({ t: 'chat', text: 'start' }))).toBeNull()
    core.banks({ a: 2500 }, 1500)
    expect(core.match.players.map(p => p.bank)).toEqual([2500, undefined])
    // nobody answered for them: they bring nothing rather than what was heard when they joined
    core.banks({}, 1500)
    expect(core.match.players.map(p => p.bank)).toEqual([0, undefined])
  })
  it('brings no bank to a start the accounts were not asked about, however the message is dressed', () => {
    const padded = JSON.stringify({ t: 'act', pad: 'x'.repeat(300), action: { a: 'start' } })
    // straight into round one: the supply stop before it is another test's business
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'config', config: { arm: false } } }), 1500)
    expect(core.starting('a', padded)).toEqual(['a', 'b'])
    core.receive('a', padded, 2000)
    expect(core.match.phase).toBe('playing')
    expect(core.match.players[0].money).toBe(1500)
    expect(core.match.banked).toBeFalsy()
  })
  it('drops what a muted player says, and hands on a report once with the chat so far', () => {
    const got: unknown[] = [], sent: unknown[] = []
    const quiet = new RoomCore({ send: (_id, m) => sent.push(m), broadcast: m => sent.push(m), setAlarm: () => {}, save: () => {}, record: () => {}, keepReplay: () => null, muted: id => (id === 'b' ? 5000 : 0), report: r => got.push(r) }, { match: createMatch('ABCDE', 1), emptySince: null })
    quiet.hello('a', 'Ann', 1000); quiet.hello('b', 'Bob', 1000)
    sent.length = 0
    quiet.receive('b', JSON.stringify({ t: 'chat', text: 'hi' }), 2000)
    expect(sent).toEqual([{ t: 'error', why: 'muted' }])
    quiet.receive('b', JSON.stringify({ t: 'chat', text: 'free again' }), 6000)
    quiet.receive('a', JSON.stringify({ t: 'report', target: 'b', reason: 'rude' }), 6001)
    quiet.receive('a', JSON.stringify({ t: 'report', target: 'b', reason: 'rude' }), 6002)
    quiet.receive('a', JSON.stringify({ t: 'report', target: 'a', reason: 'me' }), 6003)
    expect(got).toEqual([{ room: 'ABCDE', by: 'a', byName: 'Ann', target: 'b', targetName: 'Bob', reason: 'rude', chat: ['Bob: free again'] }])
  })
  it('takes a logged-in player with their bank and a guest without one, and shows nobody what it is', () => {
    expect(core.match.players.map(p => p.bank)).toEqual([4000, undefined])
    core.banks({ a: 4000 }, 2000)
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'start' } }), 2000)
    for (const viewer of ['a', 'b', undefined]) expect(JSON.stringify(publicView(core.match, 2000, false, viewer))).not.toMatch(/"bank"|"stake"/)
  })
  it('pays the difference each time a round has been settled, and never the same money twice', () => {
    core.banks({ a: 4000 }, 2000)
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'start' } }), 2000)
    // the first word says what the account began the match with, so no other match can draw on it meanwhile
    expect(paid).toEqual([{ changes: [{ id: 'a', delta: 0, stake: 4000 }], match: 'ABCDE', final: false }])
    const ann = core.match.players[0]
    ann.money += 700
    core.match.phase = 'shop'; core.match.round = 1
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'ready' } }), 3000)
    expect(paid[1]).toEqual({ changes: [{ id: 'a', delta: 700 }], match: 'ABCDE', final: false })
    core.receive('b', JSON.stringify({ t: 'chat', text: 'hi' }), 3001)
    expect(paid).toHaveLength(2)
    ann.money -= 1000
    core.match.phase = 'over'
    core.close('b', 4000)
    expect(paid[2]).toEqual({ changes: [{ id: 'a', delta: -1000 }], match: 'ABCDE', final: true })
    expect(saved!.paid!.net).toEqual({ a: -300 })
  })
  it('tells the operator how the room stands', () => {
    expect(lives.at(-1)).toMatchObject({ code: 'ABCDE', phase: 'lobby', players: 2, people: 2, host: 'Ann' })
  })
})

describe('joining a device to an account', () => {
  it('keeps the best of each', () => {
    const device = { name: 'Guest', campaign: '[3,1]', medals: '["a","b"]', record: '{"played":4,"won":3}', daily: '{"day":"2026-12-24","best":90}' }
    const account = { name: 'Dana', campaign: '[1,2,3]', medals: '["b","c"]', record: '{"played":9,"won":1}', daily: '{"day":"2026-12-24","best":120}', weekly: '{"day":"wk-2970","best":5}' }
    const got = mergeProgress(device, account)
    expect(got.name).toBe('Dana')
    expect(JSON.parse(got.campaign!)).toEqual([3, 2, 3])
    expect(JSON.parse(got.medals!).sort()).toEqual(['a', 'b', 'c'])
    expect(JSON.parse(got.record!)).toEqual({ played: 9, won: 3 })
    expect(JSON.parse(got.daily!).best).toBe(120)
    expect(got.weekly).toBe(account.weekly)
  })
  it('makes nothing out of nothing, and shrugs off damaged notes', () => {
    expect(mergeProgress({}, {})).toEqual({})
    expect(mergeProgress({ campaign: 'not json', medals: '{}' }, { record: '[]' })).toEqual({})
  })
})
