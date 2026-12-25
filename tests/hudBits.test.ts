import { describe, expect, it } from 'vitest'
import { moneyText, solutionText, turnShare, vitalTone } from '../src/shared/hudBits'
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
