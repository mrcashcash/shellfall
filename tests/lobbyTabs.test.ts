import { describe, expect, it } from 'vitest'
import { keepTab, lobbyTabs } from '../src/client/ui/lobbyTabs'
import { en } from '../src/client/lang/en'
import { he } from '../src/client/lang/he'

describe('the tabs of the room screen', () => {
  it('gives the host everything: who is here, their tank, the match and its rules', () => {
    expect(lobbyTabs(true, true)).toEqual(['players', 'tank', 'match', 'rules'])
  })
  it('gives a guest in the room the players and their own tank', () => {
    expect(lobbyTabs(false, true)).toEqual(['players', 'tank'])
  })
  it('gives someone only watching the players alone', () => {
    expect(lobbyTabs(false, false)).toEqual(['players'])
  })
  it('stays on the tab in use while it is still offered, and falls back to the players when it is not', () => {
    expect(keepTab('match', lobbyTabs(true, true))).toBe('match')
    expect(keepTab('match', lobbyTabs(false, true))).toBe('players')
    expect(keepTab('nonsense', lobbyTabs(true, true))).toBe('players')
  })
  it('names every tab and every new label in both languages', () => {
    const keys = [...lobbyTabs(true, true).map(id => `lobby.tab.${id}`), 'lobby.look.colour', 'lobby.look.body', 'lobby.look.paint', 'lobby.look.top', 'lobby.look.gear', 'lobby.shells.count', 'lobby.settings.summary', 'lobby.locked']
    for (const k of keys) for (const d of [en, he] as Record<string, string>[]) expect(d[k], k).toBeTruthy()
  })
})
