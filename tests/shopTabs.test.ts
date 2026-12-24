import { describe, expect, it } from 'vitest'
import { keepShopTab, shopTabs, shortBy } from '../src/client/ui/shopTabs'
import { en } from '../src/client/lang/en'
import { he } from '../src/client/lang/he'

describe('the tabs of the supply stop', () => {
  it('gives a player the three shelves and the round just played', () => {
    expect(shopTabs(true)).toEqual(['shells', 'upgrades', 'gear', 'round'])
  })
  it('gives someone watching only the round', () => {
    expect(shopTabs(false)).toEqual(['round'])
  })
  it('keeps the tab in use while it is offered, and otherwise opens on the first', () => {
    expect(keepShopTab('gear', shopTabs(true))).toBe('gear')
    expect(keepShopTab('gear', shopTabs(false))).toBe('round')
    expect(keepShopTab('nonsense', shopTabs(true))).toBe('shells')
  })
})

describe('how far short of a price someone is', () => {
  it('is nothing when they can pay', () => {
    expect(shortBy(500, 500)).toBe(0)
    expect(shortBy(900, 500)).toBe(0)
  })
  it('is the difference when they cannot', () => {
    expect(shortBy(374, 500)).toBe(126)
  })
})

it('names every new label of the supply stop in both languages', () => {
  for (const k of ['shop.tab.shells', 'shop.tab.upgrades', 'shop.tab.gear', 'shop.tab.round', 'shop.short', 'shop.wallet', 'shop.pack', 'shop.waiting'])
    for (const d of [en, he] as Record<string, string>[]) expect(d[k], k).toBeTruthy()
})
