import { describe, expect, it } from 'vitest'
import { KILLCAM_LEAD, KILLCAM_MAX_SECS, KILLCAM_TAIL, planKillCam, type KillCamAsk } from '../src/client/killcam'
import type { Effect } from '../src/shared/match'
import type { SimEvent } from '../src/shared/types'

const aim = { heading: 0, elevation: 45, power: 60, weapon: 'slug' as const }
/** a shell from (0,0) that lands on `me` after `secs` seconds and knocks it out */
function killingShot(secs = 2, by = 'foe', tank = 'me'): SimEvent[] {
  const dt = 0.1, n = Math.round(secs / dt) + 1, pts: number[] = []
  for (let i = 0; i < n; i++) pts.push(i * 2, 10 + i, 0)
  return [
    { k: 'path', t: 0, id: 1, kind: 'slug', dt, pts },
    { k: 'blast', t: secs, pos: { x: 40, y: 5, z: 0 }, r: 6, kind: 'slug' },
    { k: 'terrain', t: secs, x0: 0, z0: 0, w: 1, d: 1, h: [3] },
    { k: 'hit', t: secs, tank, dmg: 100, hp: 0, shield: 0, by },
    { k: 'death', t: secs, tank, by },
  ]
}
const shot = (events: SimEvent[], shooter = 'foe', final = false): Effect => ({ e: 'shot', shooter, aim, events, duration: 4, ...(final ? { final } : {}) })
const tanks = [{ id: 'me' }, { id: 'foe' }, { id: 'other' }]
const ask = (over: Partial<KillCamAsk> = {}): KillCamAsk => ({ effect: shot(killingShot()), you: 'me', phase: 'resolving', tanks, ...over })

describe('planKillCam: when it plays', () => {
  it('plays when a shot by someone else knocks out your tank, and names the shooter', () => {
    const plan = planKillCam(ask())
    expect(plan).not.toBeNull()
    expect(plan!.shooter).toBe('foe')
    expect(plan!.victim).toBe('me')
    expect(plan!.at).toBe(2)
  })
  it('plays while the match is still in play, whether the state says playing or resolving', () => {
    expect(planKillCam(ask({ phase: 'playing' }))).not.toBeNull()
    expect(planKillCam(ask({ phase: 'resolving' }))).not.toBeNull()
  })
  it('plays for the shot that ends the round too', () => {
    expect(planKillCam(ask({ effect: shot(killingShot(), 'foe', true) }))).not.toBeNull()
  })
  it('counts a fall that the shot caused', () => {
    const events: SimEvent[] = [
      { k: 'path', t: 0, id: 1, kind: 'burrower', dt: 0.1, pts: [0, 0, 0, 1, 1, 0, 2, 0, 0] },
      { k: 'blast', t: 0.2, pos: { x: 2, y: 0, z: 0 }, r: 8, kind: 'burrower' },
      { k: 'fall', t: 0.3, tank: 'me', to: { x: 2, y: -9, z: 0 }, chute: false },
      { k: 'hit', t: 0.3, tank: 'me', dmg: 30, hp: 0, shield: 0, by: 'foe' },
      { k: 'death', t: 0.3, tank: 'me', by: 'foe' },
    ]
    expect(planKillCam(ask({ effect: shot(events) }))?.shooter).toBe('foe')
  })
})

describe('planKillCam: when it does not play', () => {
  it('does not play when somebody else is knocked out', () => {
    expect(planKillCam(ask({ effect: shot(killingShot(2, 'foe', 'other')) }))).toBeNull()
  })
  it('does not play for someone watching, who has no tank', () => {
    expect(planKillCam(ask({ you: 'watcher' }))).toBeNull()
    expect(planKillCam(ask({ you: '' }))).toBeNull()
    // even if an event were to carry their id
    expect(planKillCam(ask({ you: 'watcher', effect: shot(killingShot(2, 'foe', 'watcher')) }))).toBeNull()
  })
  it('does not play when only your decoy is knocked out', () => {
    const withDecoy = [...tanks, { id: 'd1', decoy: 'me' }]
    expect(planKillCam(ask({ tanks: withDecoy, effect: shot(killingShot(2, 'foe', 'd1')) }))).toBeNull()
  })
  it('does not play when you knock yourself out', () => {
    expect(planKillCam(ask({ effect: shot(killingShot(2, 'me'), 'me') }))).toBeNull()
  })
  it('does not play for a knock-out with no shooter: fire, lightning, a mine, drowning', () => {
    const burn: Effect = { e: 'burn', events: killingShot(0, 'foe') }
    expect(planKillCam(ask({ effect: burn }))).toBeNull()
    expect(planKillCam(ask({ effect: shot(killingShot(2, '')) }))).toBeNull()
  })
  it('does not play when the knock-out is credited to someone other than the one who fired', () => {
    expect(planKillCam(ask({ effect: shot(killingShot(2, 'other'), 'foe') }))).toBeNull()
  })
  it('does not play when the shooter has no tank to look from', () => {
    expect(planKillCam(ask({ tanks: [{ id: 'me' }] }))).toBeNull()
  })
  it('does not play once the match has moved on to the shop, the results or the lobby, or there is no match', () => {
    for (const phase of ['shop', 'over', 'lobby', undefined] as const) expect(planKillCam(ask({ phase }))).toBeNull()
  })
  it('does not play with reduced motion, in a hidden tab, when catching up, or after the shot was skipped', () => {
    expect(planKillCam(ask({ reducedMotion: true }))).toBeNull()
    expect(planKillCam(ask({ hidden: true }))).toBeNull()
    expect(planKillCam(ask({ instant: true }))).toBeNull()
    expect(planKillCam(ask({ skipped: true }))).toBeNull()
  })
  it('does not play for anything that is not a shot', () => {
    expect(planKillCam(ask({ effect: { e: 'state' } }))).toBeNull()
    expect(planKillCam(ask({ effect: { e: 'moved', id: 'me', pos: { x: 0, y: 0, z: 0 }, fuel: 0 } }))).toBeNull()
  })
})

describe('planKillCam: what is shown', () => {
  it('shows the flight, the blasts and your own knock-out, and nothing that changes the ground or the tanks', () => {
    const plan = planKillCam(ask())!
    expect(plan.events.map(e => e.k)).toEqual(['path', 'blast', 'death'])
    expect(plan.start).toBe(0)
    expect(plan.end).toBeCloseTo(2 + KILLCAM_TAIL)
  })
  it('leaves out other tanks knocked out by the same shot', () => {
    const events = killingShot()
    events.push({ k: 'death', t: 2, tank: 'other', by: 'foe' })
    const deaths = planKillCam(ask({ effect: shot(events) }))!.events.filter(e => e.k === 'death')
    expect(deaths).toEqual([{ k: 'death', t: 2, tank: 'me', by: 'foe' }])
  })
  it('never lasts longer than the limit in real time, and never runs slower than the slow-motion floor', () => {
    for (const secs of [0.2, 1, 2, 3.5, 6, 12]) {
      const plan = planKillCam(ask({ effect: shot(killingShot(secs)) }))!
      expect((plan.end - plan.start) / plan.speed).toBeLessThanOrEqual(KILLCAM_MAX_SECS + 1e-9)
      expect(plan.speed).toBeGreaterThanOrEqual(0.6)
      expect(plan.speed).toBeLessThanOrEqual(1.6)
    }
  })
  it('for a long shot shows only the last stretch before the knock-out, and drops shells that had already landed', () => {
    const events = killingShot(12)
    // a first shell that came down long before
    events.unshift({ k: 'path', t: 0, id: 9, kind: 'slug', dt: 0.1, pts: [0, 0, 0, 1, 1, 0, 2, 0, 0] }, { k: 'blast', t: 0.2, pos: { x: 2, y: 0, z: 0 }, r: 5, kind: 'slug' })
    const plan = planKillCam(ask({ effect: shot(events) }))!
    expect(plan.start).toBeCloseTo(12 - KILLCAM_LEAD)
    expect(plan.events.map(e => (e.k === 'path' ? `path${e.id}` : e.k))).toEqual(['path1', 'blast', 'death'])
  })
  it('leaves out what happens after the showing ends', () => {
    const events = killingShot(2)
    events.push({ k: 'path', t: 9, id: 5, kind: 'frag', dt: 0.1, pts: [0, 0, 0, 1, 1, 0] }, { k: 'blast', t: 9.5, pos: { x: 0, y: 0, z: 0 }, r: 4, kind: 'frag' })
    expect(planKillCam(ask({ effect: shot(events) }))!.events.map(e => e.k)).toEqual(['path', 'blast', 'death'])
  })
  it('uses the knock-out of your tank, not an earlier one of somebody else', () => {
    const events: SimEvent[] = [...killingShot(1, 'foe', 'other'), ...killingShot(3)]
    expect(planKillCam(ask({ effect: shot(events) }))!.at).toBe(3)
  })
  it('does not change the events it was given', () => {
    const events = killingShot()
    const before = JSON.stringify(events)
    planKillCam(ask({ effect: shot(events) }))
    expect(JSON.stringify(events)).toBe(before)
  })
})
