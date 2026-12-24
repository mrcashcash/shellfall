import { MEDALS } from '../src/shared/achievements'
import { describe, expect, it } from 'vitest'
import { ITEM_IDS, UPGRADE_IDS, WEAPON_IDS } from '../src/shared/weapons'
import { TILES } from '../src/client/ui/menu'
import { KEY_ART, art } from '../src/client/ui/art'

// every picture file there is, by the address it is served at
const have = new Set(Object.keys(import.meta.glob('../public/art/**/*.webp')).map(f => f.replace('../public', '')))

describe('the pictures', () => {
  it('are addressed by what they show', () => {
    expect(art('shell', 'slug')).toBe('/art/shell/slug.webp')
    expect(art('menu', 'cup')).toBe('/art/menu/cup.webp')
  })
  it('exist for every shell, every piece of gear, every upgrade and every menu tile', () => {
    const all = [
      ...WEAPON_IDS.map(id => art('shell', id)), ...ITEM_IDS.map(id => art('gear', id)),
      ...UPGRADE_IDS.map(id => art('up', id)), ...[...TILES.solo, ...TILES.more].map(id => art('menu', id)),
      KEY_ART, ...MEDALS.map(k => art('medal', k.id)),
    ]
    expect(all.length).toBe(59)
    for (const url of all) expect(have.has(url), url).toBe(true)
  })
  it('has no picture that nothing shows', () => {
    expect(have.size).toBe(59)
  })
})
