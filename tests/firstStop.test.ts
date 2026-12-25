import { describe, expect, it } from 'vitest'
import { PICK_SECS, SHOP_SECS, SYSTEM, apply, armOn, createMatch, noLobby, preMatch, publicView, type Config, type Match } from '../src/shared/match'
import { BODIES, UPGRADES, WEAPONS } from '../src/shared/weapons'
import { matchFingerprint } from '../src/shared/replay'

const T0 = 1_000_000
const rejects = (m: Match, by: string, action: Parameters<typeof apply>[2], at = T0): string | null => {
  const no = apply(m, by, action, at).find(e => e.e === 'reject')
  return no && no.e === 'reject' ? no.why : null
}
const ok = (m: Match, by: string, action: Parameters<typeof apply>[2], at = T0) => expect(rejects(m, by, action, at)).toBeNull()
const player = (m: Match, id: string) => m.players.find(p => p.id === id)!

/** Ann has an account and hosts, Bob is a guest, and a hard bot makes three. */
function lobby(config: Partial<Config> = {}, opts: { annGuest?: boolean; bobMember?: boolean; bot?: 0 | 1 | 2 | 3 } = {}): Match {
  const m = createMatch('ABCDE', 99)
  ok(m, SYSTEM, { a: 'join', id: 'a', name: 'Ann' })
  ok(m, SYSTEM, { a: 'join', id: 'b', name: 'Bob' })
  if (!opts.annGuest) ok(m, SYSTEM, { a: 'bank', id: 'a', money: 0 })
  if (opts.bobMember) ok(m, SYSTEM, { a: 'bank', id: 'b', money: 0 })
  if (opts.bot !== 0) ok(m, 'a', { a: 'addBot', skill: opts.bot ?? 3 })
  ok(m, 'a', { a: 'config', config: { cash: 4000, ...config } })
  return m
}

describe('the supply stop before the first round', () => {
  it('opens when the match starts, with no round played, no ground yet and the clock running', () => {
    const m = lobby()
    ok(m, 'a', { a: 'start' })
    expect(m.phase).toBe('shop')
    expect(m.round).toBe(0)
    expect(m.world).toBeNull()
    expect(preMatch(m)).toBe(true)
    expect(m.turnEndsAt).toBe(T0 + SHOP_SECS * 1000)
    const v = publicView(m, T0, true, 'a')
    expect([v.phase, v.round, v.tanks, v.terrain]).toEqual(['shop', 0, [], undefined])
  })
  it('sells to a player with an account, for as long as the starting money lasts, and takes a purchase back', () => {
    const m = lobby({ cash: 1500 })
    ok(m, 'a', { a: 'start' })
    const had = player(m, 'a').ammo.heavy
    ok(m, 'a', { a: 'buy', item: 'heavy' })
    expect(player(m, 'a').money).toBe(1500 - WEAPONS.heavy.price)
    expect(player(m, 'a').ammo.heavy).toBe(had + WEAPONS.heavy.pack)
    ok(m, 'a', { a: 'buy', item: 'armour' })
    expect(player(m, 'a').upgrades?.armour).toBe(1)
    // nothing is sold on credit
    let bought = 0
    while (rejects(m, 'a', { a: 'buy', item: 'heavy' }) === null && bought < 100) bought++
    expect(player(m, 'a').money).toBeGreaterThanOrEqual(0)
    expect(player(m, 'a').money).toBeLessThan(WEAPONS.heavy.price)
    expect(rejects(m, 'a', { a: 'buy', item: 'heavy' })).toBe('cannot buy that')
    const before = player(m, 'a').money
    ok(m, 'a', { a: 'undo' })
    expect(player(m, 'a').money).toBe(before + WEAPONS.heavy.price)
  })
  it('refuses a guest who tries to buy, counts them as ready, and waits only for those who may buy', () => {
    const m = lobby()
    ok(m, 'a', { a: 'start' })
    expect(m.ready).toEqual(['b'])
    const before = structuredClone(player(m, 'b'))
    expect(rejects(m, 'b', { a: 'buy', item: 'heavy' })).toBe('log in to buy before the first round')
    expect(rejects(m, 'b', { a: 'buy', item: 'armour' })).toBe('log in to buy before the first round')
    expect(rejects(m, 'b', { a: 'buy', item: 'shield' })).toBe('log in to buy before the first round')
    expect(player(m, 'b')).toEqual(before)
    ok(m, 'a', { a: 'ready' })
    expect(m.phase).toBe('playing')
  })
  it('has the bots do their buying there', () => {
    const m = lobby()
    ok(m, 'a', { a: 'start' })
    const bot = player(m, 'bot1')
    expect(bot.money).toBeLessThan(4000)
    expect(bot.items.shield).toBe(1)
  })
  it('begins round one with what was bought once everyone who may buy is ready', () => {
    const m = lobby({}, { bobMember: true })
    ok(m, 'a', { a: 'start' })
    expect(m.ready).toEqual([])
    ok(m, 'a', { a: 'buy', item: 'heavy' })
    ok(m, 'a', { a: 'buy', item: 'armour' })
    ok(m, 'a', { a: 'buy', item: 'shield' })
    const spent = 4000 - player(m, 'a').money
    ok(m, 'a', { a: 'ready' })
    expect(m.phase).toBe('shop')
    const fx = apply(m, 'b', { a: 'ready' }, T0 + 5000)
    expect(fx).toEqual([{ e: 'state', terrain: true }])
    expect([m.phase, m.round]).toEqual(['playing', 0])
    expect(m.world!.tanks).toHaveLength(3)
    expect(player(m, 'a').ammo.heavy).toBe(2 + WEAPONS.heavy.pack)
    const tank = m.world!.tanks.find(t => t.id === 'a')!
    expect(tank.max).toBe(BODIES[player(m, 'a').body].hp + UPGRADES.armour.step)
    expect(tank.shield).toBeGreaterThan(0)
    // the round's own takings are counted from what was held when it began
    expect(player(m, 'a').roundBank).toBe(4000 - spent)
    // and the next stop is an ordinary one: anyone may buy
    m.phase = 'shop'; m.round = 1
    ok(m, 'b', { a: 'buy', item: 'heavy' })
  })
  it('begins round one when its clock runs out', () => {
    const m = lobby()
    ok(m, 'a', { a: 'start' })
    ok(m, 'a', { a: 'buy', item: 'heavy' })
    ok(m, SYSTEM, { a: 'timeout' }, T0 + SHOP_SECS * 1000)
    expect([m.phase, m.round]).toEqual(['playing', 0])
    expect(player(m, 'a').ammo.heavy).toBe(2 + WEAPONS.heavy.pack)
  })
  it('does not open for guests and bots alone: their match begins at once, with nothing bought', () => {
    const m = lobby({}, { annGuest: true })
    ok(m, 'a', { a: 'start' })
    expect([m.phase, m.round]).toEqual(['playing', 0])
    expect(player(m, 'bot1').money).toBe(4000)
  })
  it('plays exactly as before when the host switches it off', () => {
    const on = lobby({}, { annGuest: true }), off = lobby({ arm: false })
    ok(on, 'a', { a: 'start' })
    ok(off, 'a', { a: 'start' })
    expect(off.phase).toBe('playing')
    expect(matchFingerprint(off)).toBe(matchFingerprint(on))
    expect(off.world).toEqual(on.world)
  })
  it('is not for the modes without a shop, a day\'s challenge or a campaign level', () => {
    const base: Config = { rounds: 3, turnSecs: 40, teams: false, map: 'hills' }
    expect(armOn(base)).toBe(true)
    expect(armOn({ ...base, arm: false })).toBe(false)
    expect(armOn({ ...base, mode: 'bare' })).toBe(false)
    expect(armOn({ ...base, mode: 'range' })).toBe(false)
    expect(armOn({ ...base, daily: '2026-12-25' })).toBe(false)
    expect(armOn({ ...base, campaign: 2 })).toBe(false)
    expect(armOn({ ...base, queue: 'duel' })).toBe(true)
    expect(armOn({ ...base, tournament: { code: 'ABCDE', round: 0, slot: 0 } })).toBe(true)
    const m = lobby({ mode: 'bare', arm: true })
    ok(m, 'a', { a: 'start' })
    expect(m.phase).toBe('playing')
  })
  it('takes only on or off for the setting, and only from the host in the lobby', () => {
    const m = lobby()
    expect(m.config.arm).toBeUndefined()
    for (const junk of ['yes', 1, 0, null, {}, []]) {
      ok(m, 'a', { a: 'config', config: { arm: junk as unknown as boolean } })
      expect(m.config.arm).toBeUndefined()
    }
    ok(m, 'a', { a: 'config', config: { arm: false } })
    expect(m.config.arm).toBe(false)
    expect(rejects(m, 'b', { a: 'config', config: { arm: true } })).toBe('only the host can do that')
    ok(m, 'a', { a: 'config', config: { arm: true } })
    ok(m, 'a', { a: 'start' })
    expect(rejects(m, 'a', { a: 'config', config: { arm: false } })).toBe('only the host can do that')
    expect(m.config.arm).toBe(true)
  })
  it('lets anyone, guest or not, change tank until the round begins, and never to a tank that does not exist', () => {
    const m = lobby()
    ok(m, 'a', { a: 'start' })
    ok(m, 'b', { a: 'setup', body: 4 })
    ok(m, 'a', { a: 'setup', body: 6, paint: 1 })
    expect(player(m, 'b').body).toBe(4)
    for (const body of [-1, 8, 99, 1.5, NaN, '3' as unknown as number]) expect(rejects(m, 'b', { a: 'setup', body })).toBe('no such tank')
    expect(rejects(m, 'b', { a: 'setup', color: player(m, 'a').color })).toBe('colour not available')
    // the name and the side were settled in the lobby
    expect(rejects(m, 'b', { a: 'setup', name: 'Robert' })).toBe('not now')
    expect(rejects(m, 'b', { a: 'setup', team: 1 })).toBe('not now')
    ok(m, 'a', { a: 'ready' })
    const tank = m.world!.tanks.find(t => t.id === 'b')!
    expect(tank.max).toBe(BODIES[4].hp)
    expect(rejects(m, 'b', { a: 'setup', body: 2 })).toBe('not now')
    // nor at a supply stop later in the match
    m.phase = 'shop'; m.round = 1
    expect(rejects(m, 'b', { a: 'setup', body: 2 })).toBe('not now')
  })
  it('does not wait for someone who has gone, and goes on without them', () => {
    const m = lobby({}, { bobMember: true })
    ok(m, 'a', { a: 'start' })
    ok(m, 'a', { a: 'ready' })
    expect(m.phase).toBe('shop')
    ok(m, SYSTEM, { a: 'connected', id: 'b', on: false })
    expect(m.phase).toBe('playing')
  })
  it('keeps the money a logged-in player staked right: what is spent before round one is spent from the stake', () => {
    const m = lobby({ cash: 1500 }, { bot: 1 })
    ok(m, SYSTEM, { a: 'bank', id: 'a', money: 5000 })
    ok(m, 'a', { a: 'start' })
    expect([player(m, 'a').money, player(m, 'a').stake, m.banked]).toEqual([5000, 5000, true])
    ok(m, 'a', { a: 'buy', item: 'heavy' })
    expect(player(m, 'a').money - player(m, 'a').stake!).toBe(-WEAPONS.heavy.price)
    // nobody is shown what anyone holds or staked, only that they have an account
    const seen = publicView(m, T0, false, 'b').players.find(p => p.id === 'a')!
    expect([seen.bank, seen.stake, seen.member]).toEqual([undefined, undefined, true])
  })
  it('goes back to the lobby for a rematch, and opens again for the next match', () => {
    const m = lobby({ rounds: 3 })
    ok(m, 'a', { a: 'start' })
    ok(m, 'a', { a: 'buy', item: 'armour' })
    ok(m, 'a', { a: 'ready' })
    m.phase = 'over'
    ok(m, 'a', { a: 'rematch' })
    expect([m.phase, m.world, m.round]).toEqual(['lobby', null, 0])
    expect(player(m, 'a').upgrades).toEqual({})
    ok(m, 'a', { a: 'start' })
    expect(preMatch(m)).toBe(true)
    expect(m.ready).toEqual(['b'])
    expect(player(m, 'a').roundDmg).toBe(0)
  })
  it('takes a banned shell out of the kit before anyone is shown it', () => {
    const m = lobby({ rules: { gravity: 'normal', wind: 'normal', crates: 'normal', sudden: 'normal', banned: ['heavy'], weather: 'mixed', buildings: 'on', friendly: 'on' } })
    ok(m, 'a', { a: 'start' })
    expect(player(m, 'a').ammo.heavy).toBe(0)
    expect(rejects(m, 'a', { a: 'buy', item: 'heavy' })).toBe('cannot buy that')
  })
})

describe('the supply stop of a match that began without a wait in its room', () => {
  /** A tournament duel as the server sets it up: it starts the moment the second of its two players arrives. */
  const duel = (members: string[] = []): Match => {
    const m = createMatch('ABCDE', 7)
    ok(m, SYSTEM, { a: 'seed', allow: ['a', 'b'], tournament: { code: 'CUPPA', round: 0, slot: 0 } })
    ok(m, SYSTEM, { a: 'join', id: 'a', name: 'Ann' })
    ok(m, SYSTEM, { a: 'join', id: 'b', name: 'Bob' })
    for (const id of members) ok(m, SYSTEM, { a: 'bank', id, money: 0 })
    ok(m, SYSTEM, { a: 'start' })
    return m
  }
  it('is told from the settings: a tournament duel, not a hosted room or an open game', () => {
    const base: Config = { rounds: 3, turnSecs: 40, teams: false, map: 'hills' }
    expect(noLobby({ ...base, tournament: { code: 'ABCDE', round: 0, slot: 0 } })).toBe(true)
    expect(noLobby(base)).toBe(false)
    expect(noLobby({ ...base, queue: 'duel' })).toBe(false)
  })
  it('opens for two guests, on a short clock, with nobody counted as ready', () => {
    const m = duel()
    expect(preMatch(m)).toBe(true)
    expect(m.ready).toEqual([])
    expect(m.turnEndsAt).toBe(T0 + PICK_SECS * 1000)
    expect(PICK_SECS).toBeLessThan(SHOP_SECS)
  })
  it('lets a guest pick a tank there and still sells them nothing', () => {
    const m = duel()
    ok(m, 'b', { a: 'setup', body: 4 })
    expect(player(m, 'b').body).toBe(4)
    expect(rejects(m, 'b', { a: 'buy', item: 'heavy' })).toBe('log in to buy before the first round')
    ok(m, 'a', { a: 'ready' })
    ok(m, 'b', { a: 'ready' })
    expect(m.world!.tanks.find(t => t.id === 'b')!.shield).toBe(BODIES[4].shield)
  })
  it('ends as soon as both guests say they are ready', () => {
    const m = duel()
    ok(m, 'a', { a: 'ready' }, T0 + 2000)
    expect(m.phase).toBe('shop')
    ok(m, 'b', { a: 'ready' }, T0 + 3000)
    expect([m.phase, m.round]).toEqual(['playing', 0])
  })
  it('ends on its clock whether or not anyone said so', () => {
    const m = duel()
    ok(m, SYSTEM, { a: 'timeout' }, T0 + PICK_SECS * 1000)
    expect([m.phase, m.round]).toEqual(['playing', 0])
  })
  it('keeps the usual clock when one of the two may buy, and waits for the guest to say they are ready too', () => {
    const m = duel(['a'])
    expect(m.turnEndsAt).toBe(T0 + SHOP_SECS * 1000)
    expect(m.ready).toEqual([])
    ok(m, 'a', { a: 'buy', item: 'heavy' })
    ok(m, 'a', { a: 'ready' })
    expect(m.phase).toBe('shop')
    ok(m, 'b', { a: 'ready' })
    expect(m.phase).toBe('playing')
  })
  it('still does not open for the guests and bots of a hosted room', () => {
    const m = lobby({}, { annGuest: true })
    ok(m, 'a', { a: 'start' })
    expect(m.phase).toBe('playing')
  })
})
