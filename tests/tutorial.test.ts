import { describe, expect, it } from 'vitest'
import { STEPS, further, needsShop, resumeAt, stepDone, type Snap } from '../src/shared/tutorial'

const at: Snap = { heading: 90, elevation: 45, power: 50, fired: 0 }

describe('tutorial', () => {
  it('walks through turning, raising, power, wind, firing and correcting, in that order', () => {
    expect(STEPS.map(s => s.id)).toEqual(['turn', 'raise', 'power', 'wind', 'fire', 'adjust', 'shop', 'buy', 'pick', 'special'])
  })
  it('finishes a step only when the player does that very thing', () => {
    expect(stepDone('turn', at, { ...at, heading: 104 })).toBe(true)
    expect(stepDone('turn', at, { ...at, elevation: 70, power: 90 })).toBe(false)
    expect(stepDone('raise', at, { ...at, elevation: 49 })).toBe(true)
    expect(stepDone('raise', at, { ...at, heading: 200 })).toBe(false)
    expect(stepDone('power', at, { ...at, power: 57 })).toBe(true)
    expect(stepDone('power', at, { ...at, power: 52 })).toBe(false)
    expect(stepDone('fire', at, { ...at, fired: 1 })).toBe(true)
    expect(stepDone('fire', at, { ...at, heading: 10 })).toBe(false)
  })
  it('counts a turn across north as a small turn, not a full circle', () => {
    expect(stepDone('turn', { ...at, heading: 358 }, { ...at, heading: 3 })).toBe(false)
    expect(stepDone('turn', { ...at, heading: 355 }, { ...at, heading: 8 })).toBe(true)
  })
  it('wants a changed aim and a second shot for the correction', () => {
    expect(stepDone('adjust', { ...at, fired: 1 }, { ...at, fired: 2 })).toBe(false)
    expect(stepDone('adjust', { ...at, fired: 1 }, { ...at, power: 58, fired: 2 })).toBe(true)
  })
  it('leaves reading the wind to the player: only they can say they have looked', () => {
    expect(stepDone('wind', at, { ...at, heading: 0, elevation: 80, power: 100, fired: 9 })).toBe(false)
    expect(STEPS.find(s => s.id === 'wind')!.manual).toBe(true)
  })
})

import { en } from '../src/client/lang/en'
import { he } from '../src/client/lang/he'

describe('the part of the tutorial that teaches the shop', () => {
  it('waits for the shop to open, then for something to be bought', () => {
    expect(stepDone('shop', at, { ...at, phase: 'playing' })).toBe(false)
    expect(stepDone('shop', at, { ...at, phase: 'shop' })).toBe(true)
    expect(stepDone('buy', { ...at, bought: 3 }, { ...at, bought: 3 })).toBe(false)
    expect(stepDone('buy', { ...at, bought: 3 }, { ...at, bought: 4 })).toBe(true)
  })
  it('then for another shell to be chosen, and fired', () => {
    expect(stepDone('pick', at, { ...at, weapon: 'slug' })).toBe(false)
    expect(stepDone('pick', at, { ...at, weapon: 'heavy' })).toBe(true)
    expect(stepDone('special', { ...at, weapon: 'heavy', fired: 2 }, { ...at, weapon: 'heavy', fired: 2 })).toBe(false)
    expect(stepDone('special', { ...at, weapon: 'heavy', fired: 2 }, { ...at, weapon: 'slug', fired: 3 })).toBe(true)
    expect(stepDone('special', { ...at, weapon: 'slug', fired: 2 }, { ...at, weapon: 'slug', fired: 3 })).toBe(false)
  })
  it('knows which steps need a shop, so a match without one does not wait on them', () => {
    expect(STEPS.filter(s => needsShop(s.id)).map(s => s.id)).toEqual(['shop', 'buy', 'pick', 'special'])
  })
  it('takes up again at the step that was saved', () => {
    expect(resumeAt('buy')).toBe('buy')
    expect(resumeAt('done')).toBe('done')
    expect(resumeAt(null)).toBe('turn')
    expect(resumeAt('nonsense')).toBe('turn')
  })
  it('keeps the further of two saved steps, and a known one over an unknown one', () => {
    expect(further('buy', 'fire')).toBe('buy')
    expect(further('fire', 'buy')).toBe('buy')
    expect(further('done', 'special')).toBe('done')
    expect(further('nonsense', 'turn')).toBe('turn')
    expect(further(null, undefined)).toBe('turn')
  })
  it('has words for every step in both languages', () => {
    for (const s of STEPS) for (const d of [en, he] as Record<string, string>[]) expect(d[`tip.${s.id}`], s.id).toBeTruthy()
    for (const d of [en, he] as Record<string, string>[]) expect(d['tip.shop.buy']).toBeTruthy()
  })
})

import { SYNC_KEYS } from '../src/shared/account'
import { mergeProgress } from '../src/client/sync'

describe('the walk-through step, kept with the account', () => {
  it('is one of the notes an account keeps', () => {
    expect(SYNC_KEYS).toContain('tutorial')
  })
  it('takes the further step of the device and the account', () => {
    expect(mergeProgress({ tutorial: 'buy' }, { tutorial: 'fire' }).tutorial).toBe('buy')
    expect(mergeProgress({ tutorial: 'fire' }, { tutorial: 'done' }).tutorial).toBe('done')
    expect(mergeProgress({ tutorial: 'nonsense' }, { tutorial: 'turn' }).tutorial).toBe('turn')
  })
  it('keeps the one side that has it, and makes none up', () => {
    expect(mergeProgress({ tutorial: 'pick' }, {}).tutorial).toBe('pick')
    expect(mergeProgress({}, {}).tutorial).toBeUndefined()
  })
})
