/** The supply stop is a few short pages: the three shelves, and the round just played. */
export const SHOP_TABS = ['shells', 'upgrades', 'gear', 'round'] as const
export type ShopTab = (typeof SHOP_TABS)[number]

/** The tabs offered: a player gets the shelves and the round, someone watching only the round. */
export function shopTabs(playing: boolean): ShopTab[] {
  return SHOP_TABS.filter(id => playing || id === 'round')
}

/** The tab to show: the one in use while it is offered, else the first. */
export function keepShopTab(want: string, offered: readonly ShopTab[]): ShopTab {
  return offered.find(id => id === want) ?? offered[0]
}

/** How much more money a price needs, or nothing when it can be paid. */
export function shortBy(money: number, price: number): number {
  return Math.max(0, price - money)
}
