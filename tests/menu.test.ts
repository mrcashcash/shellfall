import { describe, expect, it } from 'vitest'
import { TABS, TILES, firstTab } from '../src/client/ui/menu'
import { en } from '../src/client/lang/en'
import { he } from '../src/client/lang/he'

const E = en as Record<string, string>, H = he as Record<string, string>

describe('the first screen\'s menu', () => {
  it('has three tabs, each named in both languages', () => {
    expect([...TABS]).toEqual(['online', 'solo', 'more'])
    for (const tab of TABS) for (const d of [E, H]) expect(d[`home.tab.${tab}`], tab).toBeTruthy()
  })
  it('lists every way to play alone and every extra exactly once', () => {
    expect([...TILES.solo]).toEqual(['practice', 'campaign', 'daily', 'weekly', 'range', 'how'])
    expect([...TILES.more]).toEqual(['profile', 'editor', 'cup', 'tables', 'medals'])
    const all = [...TILES.solo, ...TILES.more]
    expect(new Set(all).size).toBe(all.length)
  })
  it('says in one line what each choice is, in both languages', () => {
    for (const id of [...TILES.solo, ...TILES.more]) for (const d of [E, H]) {
      expect(d[`home.${id}.desc`], id).toBeTruthy()
      expect(d[`home.${id}.desc`].length, id).toBeLessThanOrEqual(64)
    }
  })
  it('opens on the tab used last, and on the online tab for an invitation or a first visit', () => {
    expect(firstTab(null, null)).toBe('online')
    expect(firstTab(null, 'solo')).toBe('solo')
    expect(firstTab(null, 'more')).toBe('more')
    expect(firstTab(null, 'nonsense')).toBe('online')
    expect(firstTab('ABCDE', 'solo')).toBe('online')
  })
  it('has the words every dialog needs', () => {
    for (const k of ['dialog.cancel', 'dialog.discard', 'dialog.delete', 'dialog.copy', 'dialog.stay', 'hud.leave.confirm', 'home.medals.title', 'home.settings', 'home.profile.title', 'profile.level', 'profile.xp', 'profile.next', 'profile.met', 'profile.met.none', 'profile.met.games', 'profile.invite', 'profile.guest', 'profile.account', 'profile.rating', 'profile.played', 'profile.won', 'profile.unrated', 'profile.top', 'profile.loading', 'profile.failed', 'profile.allOpen', 'over.xp', 'over.levelUp', 'home.level', 'profile.friends', 'profile.friends.none', 'profile.friends.asking', 'profile.friends.asked', 'profile.friends.add', 'profile.friends.accept', 'profile.friends.remove', 'profile.friends.remove.confirm']) for (const d of [E, H]) expect(d[k], k).toBeTruthy()
  })
})
