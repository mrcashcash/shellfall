import { describe, expect, it } from 'vitest'
import { recipeFor, type Recipe } from '../src/client/scene/effects/recipe'
import { WEAPONS, WEAPON_IDS } from '../src/shared/weapons'
import type { ShellKind } from '../src/shared/types'

const KINDS: ShellKind[] = [...WEAPON_IDS, 'frag']
const radius = (k: ShellKind) => (k === 'frag' || k === 'spotting' ? 6 : WEAPONS[k].blast)
const make = (k: ShellKind, low = false, wet = false): Recipe => recipeFor(k, radius(k), wet, low)
const puffs = (c: Recipe) => c.fire + c.crown * c.crownLinks + c.skirt + c.spout * 4 + c.mist

describe('recipeFor', () => {
  it('has something to show for every shell, on land and on water', () => {
    for (const k of KINDS) for (const wet of [false, true]) {
      const c = make(k, false, wet)
      expect(puffs(c), `${k} wet=${wet}`).toBeGreaterThan(5)
      for (const v of Object.values(c)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true)
    }
  })
  it('stays within what the puff pool can hold, even for the biggest shells', () => {
    for (const k of KINDS) expect(puffs(make(k)), k).toBeLessThanOrEqual(300)
  })
  it('at least roughly halves the counts on the low setting', () => {
    for (const k of KINDS) {
      const hi = make(k), lo = make(k, true)
      expect(puffs(lo), k).toBeLessThanOrEqual(puffs(hi) * 0.62)
      expect(lo.embers).toBeLessThanOrEqual(Math.ceil(hi.embers / 2))
      expect(lo.clods).toBeLessThanOrEqual(Math.ceil(hi.clods / 2))
    }
  })
  it('gives water a spout and mist, and never dirt, a scorch mark or a lingering column', () => {
    for (const k of KINDS) {
      const c = make(k, false, true)
      expect(c.spout).toBeGreaterThan(0)
      expect(c.mist).toBeGreaterThan(0)
      expect([c.crown, c.clods, c.scorch, c.column]).toEqual([0, 0, 0, 0])
    }
  })
  it('keeps the signatures: Quake has no fire but several rings, Mudslinger no fire and no burn, Sunfall two rings and a cap', () => {
    expect(make('quake').fire).toBe(0)
    expect(make('quake').rings.length).toBeGreaterThanOrEqual(3)
    expect([make('mud').fire, make('mud').scorch, make('mud').flash]).toEqual([0, 0, 0])
    expect(make('sunfall').rings.length).toBe(2)
    expect(make('sunfall').special).toBe('cap')
    expect(make('lance').special).toBe('line')
    expect(make('mole').special).toBe('geyser')
  })
  it('makes a Breaker more than a Heavy Slug and less than a Sunfall, and a Furrow mostly earth', () => {
    for (const k of ['fire', 'column', 'embers'] as const) {
      expect(make('breaker')[k], k).toBeGreaterThan(make('heavy')[k])
      expect(make('breaker')[k], k).toBeLessThan(make('sunfall')[k])
    }
    expect(make('breaker').rings.length).toBe(2)
    expect(make('furrow').fire).toBeLessThan(make('slug').fire)
    expect(make('furrow').crown).toBeGreaterThan(make('furrow').fire)
  })
  it('makes a Shunt a shove with hardly any fire or earth, and a Slow Fuse a full blast', () => {
    expect(make('shunt').fire).toBeLessThan(make('slug').fire)
    expect(make('shunt').clods).toBeLessThan(make('slug').clods)
    expect(make('shunt').column).toBe(0)
    expect(make('shunt').rings.length).toBe(2)
    expect(make('slowfuse').fire).toBeGreaterThan(make('slug').fire)
    expect(make('slowfuse').clods).toBeGreaterThanOrEqual(make('heavy').clods)
  })
  it('throws a wider crown for a Heavy Slug than for a Slug, and a taller, narrower one for a Burrower', () => {
    expect(make('heavy').crownOut).toBeGreaterThan(make('slug').crownOut)
    expect(make('burrower').crownUp).toBeGreaterThan(make('heavy').crownUp)
    expect(make('burrower').crownOut).toBeLessThan(make('slug').crownOut)
  })
})
