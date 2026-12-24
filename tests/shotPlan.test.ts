import { describe, expect, it } from 'vitest'
import { SLOW_LEAD, SLOW_RATE, planShot, pickHero, type ShotAsk } from '../src/client/scene/show/shotPlan'
import type { ShellKind, SimEvent } from '../src/shared/types'

const DT = 0.05
/** a shell thrown from the origin along +x that comes down `range` away after `secs` */
function flight(range = 120, secs = 3, kind: ShellKind = 'slug', t = 0, id = 1): SimEvent & { k: 'path' } {
  const n = Math.round(secs / DT) + 1, pts: number[] = []
  for (let i = 0; i < n; i++) { const u = i / (n - 1); pts.push(range * u, 10 + 160 * u * (1 - u), 0) }
  return { k: 'path', t, id, kind, dt: DT, pts }
}
const hit = (t: number, tank = 'foe', dmg = 30, hp = 50): SimEvent => ({ k: 'hit', t, tank, dmg, hp, shield: 0, by: 'me' })
const tanks = [{ id: 'me', x: 0, z: 0, hidden: false }, { id: 'foe', x: 122, z: 0, hidden: false }]
const ask = (over: Partial<ShotAsk> = {}): ShotAsk => ({ events: [flight(), hit(3)], shooter: 'me', tanks, auto: true, calm: false, fog: false, final: false, nth: 0, ...over })
/** the views chosen over several shots alike */
const views = (over: Partial<ShotAsk>) => [0, 1, 2, 3, 4, 5].map(nth => planShot(ask({ ...over, nth })).view)

describe('planShot: which view', () => {
  it('follows the shell, at full speed, when the automatic camera is off', () => {
    for (let nth = 0; nth < 6; nth++) expect(planShot(ask({ auto: false, nth }))).toMatchObject({ view: 'follow', slow: null, tail: 1 })
  })
  it('follows the shell, at full speed, for a player who asked for less motion', () => {
    for (let nth = 0; nth < 6; nth++) expect(planShot(ask({ calm: true, nth }))).toMatchObject({ view: 'follow', slow: null, tail: 1 })
  })
  it('follows shots too short to film', () => {
    expect(views({ events: [flight(120, 1), hit(1)] })).toEqual(Array(6).fill('follow'))
    expect(views({ events: [flight(20, 3), hit(3)] })).toEqual(Array(6).fill('follow'))
  })
  it('copes with a shot that has no flight at all', () => {
    expect(planShot(ask({ events: [{ k: 'miss', t: 0 }] }))).toMatchObject({ view: 'follow', slow: null })
  })
  it('varies between the target and the side for a shot that hits', () => {
    expect(new Set(views({}))).toEqual(new Set(['target', 'side']))
  })
  it('always waits at the target for a shot that knocks a tank out or ends the round', () => {
    expect(views({ events: [flight(), hit(3, 'foe', 80, 0), { k: 'death', t: 3, tank: 'foe', by: 'me' }] })).toEqual(Array(6).fill('target'))
    expect(views({ final: true })).toEqual(Array(6).fill('target'))
  })
  it('names the tank it waits at', () => {
    expect(planShot(ask({ final: true })).target).toBe('foe')
  })
  it('sometimes waits at a near miss, so the view does not give the result away', () => {
    expect(views({ events: [flight()] })).toContain('target')
  })
  it('never waits at a tank when the shell lands far from all of them', () => {
    const seen = views({ events: [flight(80)] })
    expect(seen).not.toContain('target')
    expect(new Set(seen)).toEqual(new Set(['follow', 'side']))
  })
  it('never goes to a tank hidden in smoke, and in fog stays with the shell', () => {
    expect(views({ tanks: [tanks[0], { ...tanks[1], hidden: true }], final: true })).not.toContain('target')
    expect(views({ fog: true, final: true })).toEqual(Array(6).fill('follow'))
  })
  it('watches a shell that splits from the side', () => {
    const split = [flight(100, 2.5, 'scatter'), flight(20, 0.6, 'frag', 2.5, 2), hit(3.1)]
    expect(views({ events: split })).toEqual(Array(6).fill('side'))
  })
  it('does not wait at the shooter for a shell that comes back down on it', () => {
    expect(views({ events: [flight(60, 3), hit(3, 'me')] })).not.toContain('target')
  })
})

describe('planShot: slow motion', () => {
  it('slows the last half second before the hit', () => {
    expect(planShot(ask()).slow).toEqual({ from: 3 - SLOW_LEAD, to: 3 })
  })
  it('does not slow a miss, a graze or a tank burnt long after the landing', () => {
    expect(planShot(ask({ events: [flight()] })).slow).toBeNull()
    expect(planShot(ask({ events: [flight(), hit(3, 'foe', 2)] })).slow).toBeNull()
    expect(planShot(ask({ events: [flight(), hit(5)] })).slow).toBeNull()
  })
  it('gives nothing away about a hidden tank', () => {
    expect(planShot(ask({ tanks: [tanks[0], { ...tanks[1], hidden: true }] })).slow).toBeNull()
    expect(planShot(ask({ fog: true })).slow).toBeNull()
  })
  it('takes the time it adds back from the wait after the shot, so the next turn is not held up', () => {
    const { tail } = planShot(ask()), added = SLOW_LEAD / SLOW_RATE - SLOW_LEAD
    expect(added + tail).toBeLessThan(1.5)
    expect(tail).toBeGreaterThan(0.4)
  })
})

describe('pickHero: whose portrait closes a round', () => {
  const alive = (id: string, ok = true) => ({ id, alive: ok })
  const scores = [{ id: 'a', score: 10 }, { id: 'b', score: 90 }, { id: 'c', score: 40 }]
  it('is the last one standing after a round', () => {
    expect(pickHero('shop', [alive('a'), alive('b', false)], scores, 'a')).toBe('a')
  })
  it('is the best score at the end of the match, if that tank still stands', () => {
    expect(pickHero('over', [alive('a'), alive('b'), alive('c')], scores, 'a')).toBe('b')
  })
  it('is still the match winner when their tank is a wreck, so the name on the screen matches the tank', () => {
    expect(pickHero('over', [alive('a'), alive('b', false), alive('c')], scores, null)).toBe('b')
  })
  it('is nobody when no tank is left, and never a decoy or a practice target', () => {
    expect(pickHero('shop', [alive('b', false)], scores, null)).toBeNull()
    expect(pickHero('over', [], scores, null)).toBeNull()
    expect(pickHero('over', [{ id: 'd', alive: true, decoy: 'b' }, { id: 't', alive: true, target: true }], scores, null)).toBeNull()
  })
  it('is nobody while a round is being played', () => {
    expect(pickHero('playing', [alive('a')], scores, null)).toBeNull()
  })
})
