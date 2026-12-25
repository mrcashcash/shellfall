import { describe, expect, it } from 'vitest'
import { directPaid, moneyText, solutionText, turnShare, vitalTone } from '../src/shared/hudBits'
import { SYSTEM, apply, createMatch } from '../src/shared/match'
import { flatTerrain } from '../src/shared/terrain'
import { DIRECT_CASH } from '../src/shared/weapons'
import { ELEV_MAX } from '../src/shared/constants'
import { en } from '../src/client/lang/en'
import { rankIds } from '../src/client/ui/rankIds'

describe('how much of a turn is left, as a share of the bar', () => {
  it('is full at the start and empty at the end', () => {
    expect(turnShare(40, 40)).toBe(100)
    expect(turnShare(0, 40)).toBe(0)
  })
  it('is in proportion between, and never outside the bar', () => {
    expect(turnShare(10, 40)).toBe(25)
    expect(turnShare(55, 40)).toBe(100)
    expect(turnShare(-3, 40)).toBe(0)
  })
  it('is empty when the turn has no length to measure against', () => {
    expect(turnShare(10, 0)).toBe(0)
  })
})

describe('how a hull reading is coloured', () => {
  it('is fine above half, a warning down to a quarter, and low under that', () => {
    expect(vitalTone(100, 100)).toBe('ok')
    expect(vitalTone(51, 100)).toBe('ok')
    expect(vitalTone(50, 100)).toBe('warn')
    expect(vitalTone(26, 100)).toBe('warn')
    expect(vitalTone(25, 100)).toBe('low')
    expect(vitalTone(0, 100)).toBe('low')
  })
  it('measures against the tank it is, so a heavier hull is judged by its own size', () => {
    expect(vitalTone(60, 130)).toBe('warn')
  })
})

describe('the line under the trigger', () => {
  it('says the shell, the barrel angle and the power about to be fired, in whole numbers', () => {
    expect(solutionText('Heavy Slug', 45.4, 61.6)).toBe('Heavy Slug  45°  62')
  })
})

it('names the new labels of the match screen in the dictionary', () => {
  for (const k of ['hud.fire.hint'])
    for (const d of [en] as Record<string, string>[]) expect(d[k], k).toBeTruthy()
})

describe('whose rank a list of players asks for', () => {
  it('is every person once, in the order given, and never a bot or a line with nobody behind it', () => {
    expect(rankIds([{ id: 'a', bot: 0 }, { id: 'bot1', bot: 2 }, { id: 'b', bot: 0 }, { id: 'a', bot: 0 }, { id: '', bot: 0 }])).toEqual(['a', 'b'])
  })
  it('is nobody for an empty room', () => {
    expect(rankIds([])).toEqual([])
  })
})

describe('a sum of money as it is written', () => {
  it('has its thousands apart and no cents', () => {
    expect(moneyText(0)).toBe('$0')
    expect(moneyText(1500)).toBe('$1,500')
    expect(moneyText(249.6)).toBe('$250')
  })
  it('puts the sign of a loss before the dollar', () => {
    expect(moneyText(-102)).toBe('-$102')
    expect(moneyText(-1234.4)).toBe('-$1,234')
    expect(moneyText(-0.2)).toBe('$0')
  })
})

describe('whether a direct hit is shown with its bonus', () => {
  const players = [{ id: 'a', team: 0 }, { id: 'b', team: 1 }, { id: 'c', team: 0 }]
  it('is shown for a shell landed on someone else', () => {
    expect(directPaid({ id: 'b' }, 'a', players, false)).toBe(true)
    expect(directPaid({ id: 'c' }, 'a', players, false)).toBe(true)
    expect(directPaid({ id: 'b' }, 'a', players, true)).toBe(true)
    // a practice target is nobody's tank, and pays
    expect(directPaid({ id: 'target1' }, 'a', players, false)).toBe(true)
  })
  it('is not shown for one landed on the gunner\'s own tank, their own side, or a dummy', () => {
    expect(directPaid({ id: 'a' }, 'a', players, false)).toBe(false)
    expect(directPaid({ id: 'c' }, 'a', players, true)).toBe(false)
    expect(directPaid({ id: 'decoy1', decoy: 'b' }, 'a', players, false)).toBe(false)
    expect(directPaid({ id: 'b' }, 'nobody', players, false)).toBe(false)
  })
  it('agrees with what the rules pay: a shell dropped on your own tank brings no bonus, one on a rival does', () => {
    /** a fires straight up, or at b sixty away; returns what a's money did and whether the hit was direct */
    const shot = (self: boolean) => {
      const m = createMatch('ABCDE', 7)
      apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, 0)
      apply(m, SYSTEM, { a: 'join', id: 'b', name: 'B' }, 0)
      apply(m, 'a', { a: 'config', config: { rules: { crates: 'none', sudden: 'off', buildings: 'off', weather: 'clear', wind: 'none' } as never } }, 0)
      apply(m, 'a', { a: 'start' }, 0)
      const w = m.world!
      w.terrain = flatTerrain(10)
      w.wind = { x: 0, y: 0, z: 0 }
      m.order = ['a', 'b']
      m.turn = 0
      for (const t of w.tanks) { t.pos = { x: t.id === 'a' ? 0 : 60, y: 10, z: 0 }; t.shield = 0; t.chutes = 0 }
      const before = m.players[0].money
      let hit: { tank: string; by: string; dmg: number } | undefined
      for (let power = self ? 5 : 20; power <= 70 && !hit; power += 0.25) {
        const trial = structuredClone(m)
        const fx = apply(trial, 'a', { a: 'fire', aim: { heading: 0, elevation: self ? ELEV_MAX : 45, power, weapon: 'slug' } }, 1000)
        for (const e of fx) if (e.e === 'shot') for (const s of e.events) if (s.k === 'hit' && s.direct) { hit = s; Object.assign(m, trial) }
      }
      expect(hit, self ? 'own tank' : 'rival').toBeDefined()
      return { gain: m.players[0].money - before, dmg: hit!.dmg, shown: directPaid({ id: hit!.tank }, hit!.by, m.players, false) }
    }
    const own = shot(true), rival = shot(false)
    expect(own.shown).toBe(false)
    expect(own.gain).toBeLessThanOrEqual(0)
    expect(rival.shown).toBe(true)
    expect(rival.gain).toBeGreaterThanOrEqual(DIRECT_CASH)
  })
})

describe('the finisher chip beside Fire', () => {
  const words = en as Record<string, string>
  it('has a name for every finisher and for none, and the words around them', async () => {
    const { FINISHERS } = await import('../src/shared/finish')
    for (const id of [...FINISHERS, 'none']) expect(words[`finisher.${id}`], id).toBeTruthy()
    for (const k of ['finisher.title', 'finisher.hint', 'finisher.chip', 'lobby.fun']) expect(words[k], k).toBeTruthy()
  })
  it('says which one is armed in its accessible name', async () => {
    const { format } = await import('../src/client/i18n')
    expect(format(words['finisher.chip'], { name: words['finisher.hand'] })).toBe('Finisher: The Hand')
  })
})
