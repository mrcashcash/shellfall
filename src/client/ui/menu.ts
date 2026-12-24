/** The first screen's menu: three tabs, and under two of them a grid of choices, each with a line saying what it is. */
export const TABS = ['online', 'solo', 'more'] as const
export type Tab = (typeof TABS)[number]

export const TILES = {
  solo: ['practice', 'campaign', 'daily', 'weekly', 'range', 'how'],
  more: ['profile', 'editor', 'cup', 'tables', 'medals'],
} as const
export type Tile = (typeof TILES)['solo' | 'more'][number]

/** The tab to open on: an invitation is answered on the online tab, otherwise the one used last. */
export function firstTab(invited: string | null, saved: string | null): Tab {
  if (invited) return 'online'
  return (TABS as readonly string[]).includes(saved ?? '') ? (saved as Tab) : 'online'
}
