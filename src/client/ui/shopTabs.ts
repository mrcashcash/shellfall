/** The supply stop is a few short pages: the three shelves, and the round just played or, before the first, the player's own tank. */
export const SHOP_TABS = ['tank', 'shells', 'upgrades', 'gear', 'round'] as const
export type ShopTab = (typeof SHOP_TABS)[number]

/**
 * The tabs offered: a player gets the shelves and the round, someone watching only the round. Before the first round
 * there is no round to look back on: a player gets their tank in its place, which can still be changed there.
 */
export function shopTabs(playing: boolean, first = false): ShopTab[] {
  return SHOP_TABS.filter(id => (playing ? id !== (first ? 'round' : 'tank') : id === 'round'))
}

/** The tab to show: the one in use while it is offered, else the first. */
export function keepShopTab(want: string, offered: readonly ShopTab[]): ShopTab {
  return offered.find(id => id === want) ?? offered[0]
}

/** How much more money a price needs, or nothing when it can be paid. */
export function shortBy(money: number, price: number): number {
  return Math.max(0, price - money)
}
