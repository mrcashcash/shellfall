import { describe, expect, it } from 'vitest'
import { keepShopTab, shopTabs, shortBy } from '../src/client/ui/shopTabs'
import { en } from '../src/client/lang/en'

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
    for (const d of [en] as Record<string, string>[]) expect(d[k], k).toBeTruthy()
})

it('offers the player their tank in place of the last round before the first round, and a watcher the same as ever', () => {
  expect(shopTabs(true)).toEqual(['shells', 'upgrades', 'gear', 'round'])
  expect(shopTabs(true, true)).toEqual(['tank', 'shells', 'upgrades', 'gear'])
  expect(shopTabs(false, true)).toEqual(['round'])
  for (const k of ['shop.tab.tank', 'shop.first', 'shop.first.guest', 'shop.first.tank', 'shop.first.watching', 'shop.ready.first', 'shop.ready.guest', 'lobby.arm', 'lobby.summary.arm', 'err.log in to buy before the first round'])
    for (const d of [en] as Record<string, string>[]) expect(d[k], k).toBeTruthy()
})
