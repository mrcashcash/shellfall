import { describe, expect, it } from 'vitest'
import { SHELF, shellFacts } from '../src/client/ui/shelf'
import { WEAPON_IDS } from '../src/shared/weapons'

describe('the shop shelves', () => {
  it('put every shell that is for sale on exactly one shelf', () => {
    const all = SHELF.flatMap(([, ids]) => ids)
    expect([...all].sort()).toEqual(WEAPON_IDS.filter(id => id !== 'slug').sort())
  })
  it('print damage, blast and the price of one shot', () => {
    expect(shellFacts('heavy')).toEqual([['dmg', '44'], ['blast', '12'], ['shot', '$167']])
    expect(shellFacts('scatter')[0]).toEqual(['dmg', '5 × 22'])
  })
  it('print a Furrow\'s damage once: its five craters hurt a tank once', () => {
    expect(shellFacts('furrow')).toEqual([['dmg', '20'], ['blast', '5'], ['shot', '$225']])
  })
  it('do not print a damage figure for shells that do none, and give fire its own', () => {
    expect(shellFacts('smoke').map(f => f[0])).toEqual(['reach', 'shot'])
    expect(shellFacts('ember')[0]).toEqual(['fire', '18'])
  })
})
