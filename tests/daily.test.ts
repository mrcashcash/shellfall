import { describe, expect, it } from 'vitest'
import { dailyActions, dayOf } from '../src/shared/daily'
import { SYSTEM, apply, createMatch, type Match } from '../src/shared/match'

const NOON = Date.UTC(2026, 11, 24, 12)

function play(roomSeed: number, day: string, now = NOON): Match {
  const m = createMatch('ABCDE', roomSeed)
  apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, now)
  for (const action of dailyActions(day)) apply(m, 'a', action, now)
  return m
}

describe('daily challenge', () => {
  it('names the day in UTC', () => {
    expect(dayOf(NOON)).toBe('2026-12-24')
    expect(dayOf(Date.UTC(2027, 0, 1, 0, 0, 1))).toBe('2027-01-01')
  })
  it('gives everyone the same ground, sky, foes and places on the same day', () => {
    const one = play(1, '2026-12-24'), two = play(987654, '2026-12-24')
    expect(one.phase).toBe('playing')
    expect(one.config.daily).toBe('2026-12-24')
    expect(Array.from(two.world!.terrain.h)).toEqual(Array.from(one.world!.terrain.h))
    expect(two.world!.tanks.map(t => t.pos)).toEqual(one.world!.tanks.map(t => t.pos))
    expect(two.world!.wind).toEqual(one.world!.wind)
    expect(two.weather).toBe(one.weather)
    expect(two.players.map(p => p.bot)).toEqual(one.players.map(p => p.bot))
  })
  it('gives a different match on a different day', () => {
    const one = play(1, '2026-12-24'), next = play(1, '2026-12-25', NOON + 86_400_000)
    expect(Array.from(next.world!.terrain.h)).not.toEqual(Array.from(one.world!.terrain.h))
  })
  it('always has between two and three bots and three rounds', () => {
    for (let d = 1; d <= 28; d++) {
      const day = `2027-02-${String(d).padStart(2, '0')}`, acts = dailyActions(day)
      const bots = acts.filter(a => a.a === 'addBot').length
      expect(bots).toBeGreaterThanOrEqual(2)
      expect(bots).toBeLessThanOrEqual(3)
      expect(acts[0]).toMatchObject({ a: 'config', config: { daily: day, rounds: 3 } })
      expect(acts[acts.length - 1]).toEqual({ a: 'start' })
    }
  })
  it('refuses a day that is not today or yesterday, and junk', () => {
    const m = createMatch('ABCDE', 5)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, NOON)
    apply(m, 'a', { a: 'config', config: { daily: '2026-12-20' } }, NOON)
    expect(m.config.daily ?? null).toBeNull()
    apply(m, 'a', { a: 'config', config: { daily: 'tomorrow' as string } }, NOON)
    expect(m.config.daily ?? null).toBeNull()
    apply(m, 'a', { a: 'config', config: { daily: '2026-12-23' } }, NOON)
    expect(m.config.daily).toBe('2026-12-23')
    apply(m, 'a', { a: 'config', config: { daily: null } }, NOON)
    expect(m.config.daily).toBeNull()
  })
  it('lets nobody else into the room', () => {
    const m = createMatch('ABCDE', 5)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, NOON)
    apply(m, 'a', { a: 'config', config: { daily: '2026-12-24' } }, NOON)
    apply(m, SYSTEM, { a: 'join', id: 'b', name: 'B' }, NOON)
    expect(m.players.filter(p => !p.bot).length).toBe(1)
  })
})

describe('daily challenge cannot be made easier', () => {
  const lobbyFor = (day: string) => {
    const m = createMatch('ABCDE', 3)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, NOON)
    return { m, acts: dailyActions(day) }
  }
  it('plays the set match even if the host changes the rules, the map or the bots after choosing it', () => {
    const honest = play(1, '2026-12-24')
    const { m, acts } = lobbyFor('2026-12-24')
    apply(m, 'a', acts[0], NOON)
    apply(m, 'a', { a: 'config', config: { map: 'plains', cash: 4000, rounds: 10, mode: 'hill', rules: { gravity: 'low', wind: 'none', crates: 'many', sudden: 'off', banned: [], weather: 'clear', buildings: 'off', friendly: 'on' } } }, NOON)
    apply(m, 'a', { a: 'addBot', skill: 1 }, NOON)
    apply(m, 'a', { a: 'start' }, NOON)
    expect(m.phase).toBe('playing')
    expect(m.config).toEqual(honest.config)
    expect(m.players.map(p => p.bot)).toEqual(honest.players.map(p => p.bot))
    expect(Array.from(m.world!.terrain.h)).toEqual(Array.from(honest.world!.terrain.h))
    expect(m.players.find(p => p.id === 'a')!.money).toBe(honest.players.find(p => p.id === 'a')!.money)
  })
  it('ignores a drawn map', async () => {
    const { encodeMap } = await import('../src/shared/custommap')
    const { flatTerrain } = await import('../src/shared/terrain')
    const honest = play(1, '2026-12-24')
    const { m, acts } = lobbyFor('2026-12-24')
    apply(m, 'a', acts[0], NOON)
    apply(m, 'a', { a: 'map', data: encodeMap(flatTerrain(30).h) }, NOON)
    apply(m, 'a', { a: 'start' }, NOON)
    expect(m.config.custom).toBeFalsy()
    expect(Array.from(m.world!.terrain.h)).toEqual(Array.from(honest.world!.terrain.h))
  })
  it('keeps upgrades and shells bought elsewhere out of it', () => {
    const { m, acts } = lobbyFor('2026-12-24')
    const me = m.players[0]
    me.upgrades = { armour: 3 }
    me.ammo.heavy = 99
    for (const act of acts) apply(m, 'a', act, NOON)
    const honest = play(1, '2026-12-24').players.find(p => p.id === 'a')!
    expect(me.upgrades ?? {}).toEqual(honest.upgrades ?? {})
    expect(me.ammo).toEqual(honest.ammo)
  })
})

describe('weekly twist', () => {
  it('names the week the same for everyone and changes on Monday', async () => {
    const { weekKey, isWeek } = await import('../src/shared/daily')
    const thu = Date.UTC(2026, 11, 24, 12), sun = Date.UTC(2026, 11, 27, 23), mon = Date.UTC(2026, 11, 28, 0, 1)
    expect(weekKey(thu)).toBe(weekKey(sun))
    expect(weekKey(mon)).not.toBe(weekKey(sun))
    expect(isWeek(weekKey(thu))).toBe(true)
    expect(isWeek('2026-12-24')).toBe(false)
  })
  it('gives each week one named twist, and neighbouring weeks different ones', async () => {
    const { weekKey, dailySetup, TWISTS, twistOf } = await import('../src/shared/daily')
    const a = weekKey(NOON), b = weekKey(NOON + 7 * 86_400_000)
    expect(TWISTS).toContain(twistOf(a))
    expect(twistOf(a)).not.toBe(twistOf(b))
    expect(dailySetup(a)).toEqual(dailySetup(a))
    expect(dailySetup(a).config.daily).toBe(a)
  })
  it('is accepted only for the week it is, and plays the set match whatever the host changes', async () => {
    const { weekKey, dailySetup } = await import('../src/shared/daily')
    const key = weekKey(NOON), set = dailySetup(key)
    const m = createMatch('ABCDE', 3)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, NOON)
    apply(m, 'a', { a: 'config', config: { daily: weekKey(NOON - 30 * 86_400_000) } }, NOON)
    expect(m.config.daily ?? null).toBeNull()
    apply(m, 'a', { a: 'config', config: { daily: key } }, NOON)
    expect(m.config.daily).toBe(key)
    apply(m, 'a', { a: 'config', config: { cash: 4000, rounds: 10 } }, NOON)
    apply(m, 'a', { a: 'start' }, NOON)
    expect(m.phase).toBe('playing')
    expect(m.config.rules).toEqual(set.config.rules)
    expect(m.config.rounds).toBe(set.config.rounds)
    expect(m.players.filter(p => p.bot).length).toBe(set.bots.length)
  })
})
