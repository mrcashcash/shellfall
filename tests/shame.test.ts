import { describe, expect, it } from 'vitest'
import { MILES_OFF, shameOf } from '../src/client/shame'
import { UNAIMED } from '../src/shared/shooting'
import type { Aim, SimEvent, Vec3, WeaponId } from '../src/shared/types'

type T = { id: string; pos: Vec3; alive: boolean; decoy?: string; target?: boolean }
const at = (x: number, z = 0, y = 0): Vec3 => ({ x, y, z })
const tank = (id: string, x: number, more: Partial<T> = {}): T => ({ id, pos: at(x), alive: true, ...more })
const aim = (weapon: WeaponId = 'slug'): Aim => ({ heading: 0, elevation: 45, power: 50, weapon })
const blast = (x: number, z = 0, y = 0): SimEvent => ({ k: 'blast', t: 2, pos: at(x, z, y), r: 6, kind: 'slug' })
const hit = (tankId: string, by: string, dmg = 20): SimEvent => ({ k: 'hit', t: 2, tank: tankId, dmg, hp: 80, shield: 0, by })
const miss: SimEvent = { k: 'miss', t: 3 }

/** the shooter `a` at the origin and one enemy `b` 100 away */
const two = (): T[] => [tank('a', 0), tank('b', 100)]
const shot = (events: SimEvent[], more: { aim?: Aim; finish?: { kind: 'hand'; tank: string; t: number }; spot?: unknown } = {}) =>
  ({ shooter: 'a', aim: aim(), events, ...more })

describe('shame moments', () => {
  it('starts at three times the camera\'s near distance', () => {
    expect(MILES_OFF).toBe(54)
  })

  it('is an own goal when the shooter\'s own shell hurts the shooter\'s own tank', () => {
    expect(shameOf(shot([blast(2), hit('a', 'a')]), two(), true)).toBe('own')
  })

  it('is no own goal when the hit did no damage, or was someone else\'s doing', () => {
    expect(shameOf(shot([blast(90), hit('a', 'a', 0)]), two(), true)).toBe(null)
    expect(shameOf(shot([blast(90), hit('a', 'b')]), two(), true)).toBe(null)
    expect(shameOf(shot([blast(90), hit('b', 'a')]), two(), true)).toBe(null)
  })

  it('is miles off when the shell leaves the map', () => {
    expect(shameOf(shot([miss]), two(), true)).toBe('miles')
  })

  it('is miles off when every blast is far from every other tank', () => {
    expect(shameOf(shot([blast(30)]), two(), true)).toBe('miles')
    expect(shameOf(shot([blast(30), blast(20, 10)]), two(), true)).toBe('miles')
  })

  it('is not miles off when any one blast is near any one tank', () => {
    expect(shameOf(shot([blast(30), blast(95)]), two(), true)).toBe(null)
    expect(shameOf(shot([blast(-150)]), [...two(), tank('c', -160)], true)).toBe(null)
  })

  it('counts a blast 53 away as near, and 55 away as miles off', () => {
    expect(shameOf(shot([blast(100 - 53)]), two(), true)).toBe(null)
    expect(shameOf(shot([blast(100 - 55)]), two(), true)).toBe('miles')
    expect(shameOf(shot([blast(100, 53)]), two(), true)).toBe(null)
    expect(shameOf(shot([blast(100, 55)]), two(), true)).toBe('miles')
    // the line itself: exactly MILES_OFF away is still near, anything past it is not
    expect(shameOf(shot([blast(100 - MILES_OFF)]), two(), true)).toBe(null)
    expect(shameOf(shot([blast(100 - MILES_OFF - 0.01)]), two(), true)).toBe('miles')
  })

  it('in fog never says how far off a tank was, only that the shell left the map', () => {
    expect(shameOf(shot([blast(30)]), two(), true, true)).toBe(null)
    expect(shameOf(shot([miss]), two(), true, true)).toBe('miles')
    expect(shameOf(shot([blast(2), hit('a', 'a')]), two(), true, true)).toBe('own')
  })

  it('measures along the ground, not up and down', () => {
    expect(shameOf(shot([blast(60, 0, 500)]), two(), true)).toBe(null)
  })

  it('does not count landing near the shooter\'s own tank as near', () => {
    expect(shameOf(shot([blast(5)]), two(), true)).toBe('miles')
  })

  it('counts decoys and range targets as tanks to hit, the shooter\'s own decoy too', () => {
    const far = tank('b', 300)
    expect(shameOf(shot([blast(100)]), [tank('a', 0), far, tank('d', 110, { decoy: 'b' })], true)).toBe(null)
    expect(shameOf(shot([blast(100)]), [tank('a', 0), far, tank('d', 110, { decoy: 'a' })], true)).toBe(null)
    expect(shameOf(shot([blast(100)]), [tank('a', 0), far, tank('t', 110, { target: true })], true)).toBe(null)
  })

  it('does not count a wreck as a tank to land near', () => {
    expect(shameOf(shot([blast(100)]), [tank('a', 0), tank('b', 300), tank('c', 100, { alive: false })], true)).toBe('miles')
  })

  it('says nothing when no other tank is alive', () => {
    const alone = [tank('a', 0), tank('b', 100, { alive: false })]
    expect(shameOf(shot([blast(30)]), alone, true)).toBe(null)
    expect(shameOf(shot([miss]), alone, true)).toBe(null)
    expect(shameOf(shot([blast(30)]), [tank('a', 0)], true)).toBe(null)
  })

  it('says nothing when the shell hurt somebody else, even if they are a wreck by now', () => {
    const after = [tank('a', 0), tank('b', 100, { alive: false }), tank('c', 300)]
    expect(shameOf(shot([blast(100), hit('b', 'a', 40)]), after, true)).toBe(null)
  })

  it('says nothing when a shot has neither a miss nor a blast', () => {
    expect(shameOf(shot([]), two(), true)).toBe(null)
    expect(shameOf(shot([{ k: 'path', t: 0, id: 1, kind: 'slug', dt: 0.05, pts: [0, 0, 0] }]), two(), true)).toBe(null)
  })

  it('lets an own goal win over miles off', () => {
    expect(shameOf(shot([blast(2), hit('a', 'a'), miss]), two(), true)).toBe('own')
    expect(shameOf(shot([blast(2), hit('a', 'a')]), [tank('a', 0), tank('b', 300)], true)).toBe('own')
  })

  it('is off in Serious mode', () => {
    expect(shameOf(shot([blast(2), hit('a', 'a')]), two(), false)).toBe(null)
    expect(shameOf(shot([miss]), two(), false)).toBe(null)
  })

  it('says nothing on a shot that earned a finisher, even if it also hit the shooter', () => {
    const finish = { kind: 'hand' as const, tank: 'b', t: 2.4 }
    const events = [blast(2), hit('a', 'a'), hit('b', 'a', 100), { k: 'death', t: 2, tank: 'b', by: 'a' } as SimEvent]
    expect(shameOf(shot(events, { finish }), two(), true)).toBe(null)
    expect(shameOf(shot([miss], { finish }), two(), true)).toBe(null)
  })

  it('never counts a Spotting Round', () => {
    expect(shameOf(shot([miss], { spot: true }), two(), true)).toBe(null)
    expect(shameOf(shot([{ k: 'spot', t: 2, pos: at(30) }], { spot: true }), two(), true)).toBe(null)
    // a stored shot that lost its mark still shows what it was by its shell
    expect(shameOf(shot([{ k: 'path', t: 0, id: 1, kind: 'spotting', dt: 0.05, pts: [0, 0, 0] }, miss]), two(), true)).toBe(null)
  })

  it.each([...UNAIMED] as WeaponId[])('never counts a %s, which is not meant to hit', w => {
    expect(shameOf(shot([blast(30)], { aim: aim(w) }), two(), true)).toBe(null)
    expect(shameOf(shot([miss], { aim: aim(w) }), two(), true)).toBe(null)
    expect(shameOf(shot([blast(2), hit('a', 'a')], { aim: aim(w) }), two(), true)).toBe(null)
  })
})
