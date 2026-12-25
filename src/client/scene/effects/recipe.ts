import type { ShellKind } from '../../../shared/types'

/**
 * What each shell's blast is made of: how many of each layer and how they are thrown.
 * Only numbers live here; `blast.ts` and its neighbours turn them into pictures.
 */

/** A ring that runs outward over the ground. `reach` is in blast radii, `lift` heaves the ground surface as it passes. */
export interface RingSpec { reach: number; span: number; delay: number; lift: number; dust: number; glow: number }

export type Special = 'none' | 'line' | 'crackle' | 'sheet' | 'area' | 'geyser' | 'cap' | 'blobs' | 'skim'

export interface Recipe {
  /** size of the white core, in blast radii; 0 for none */
  flash: number
  /** strength of the light thrown on the ground and tanks */
  light: number
  tint: number
  /** fireball puffs, and how strongly they go up, go out, and how big they get */
  fire: number; fireUp: number; fireOut: number; fireSize: number
  /** how much of the fireball turns to smoke rather than burning out */
  soot: number
  /** jets of earth, the puffs in each, and the shape of the throw */
  crown: number; crownLinks: number; crownUp: number; crownOut: number
  /** solid lumps of earth, and how many of them trail smoke and flame */
  clods: number; trails: number
  embers: number; emberSpeed: number
  /** low dust pushed out along the ground */
  skirt: number
  /** seconds the smoke column goes on rising */
  column: number
  /** scorch radius in blast radii, and how brightly its rim starts out */
  scorch: number; rim: number
  rings: RingSpec[]
  /** water: jets of white water, and drifting mist */
  spout: number; mist: number
  special: Special
}

const ring = (reach: number, span: number, delay = 0, lift = 0, dust = 0.6, glow = 0.5): RingSpec => ({ reach, span, delay, lift, dust, glow })

const FIRE = 0xffffff

const BASE: Recipe = {
  flash: 1.5, light: 1, tint: FIRE,
  fire: 26, fireUp: 1, fireOut: 1, fireSize: 1, soot: 0.85,
  crown: 13, crownLinks: 5, crownUp: 1, crownOut: 1,
  clods: 34, trails: 5, embers: 60, emberSpeed: 1, skirt: 16,
  column: 3.4, scorch: 1.35, rim: 1, rings: [ring(2.4, 0.55)],
  spout: 0, mist: 0, special: 'none',
}

/** A quick, dry crack: what one of several small shells makes. */
const CRACKER: Partial<Recipe> = {
  flash: 1.9, light: 0.7, fire: 11, fireOut: 1.3, fireSize: 0.8, soot: 0.6, crown: 7, crownLinks: 4, crownUp: 0.8,
  clods: 12, trails: 2, embers: 46, emberSpeed: 1.35, skirt: 8, column: 0.9, scorch: 1.15, rim: 0.8, rings: [ring(2.2, 0.35)], special: 'crackle',
}

const KINDS: Partial<Record<ShellKind, Partial<Recipe>>> = {
  // a low heavy thump: broad fire that stays near the ground under a wide crown of earth
  heavy: { flash: 1.35, light: 1.2, fire: 34, fireUp: 0.8, fireOut: 1.1, fireSize: 1.1, crown: 19, crownLinks: 6, crownUp: 1.05, crownOut: 1.5, clods: 70, trails: 9, embers: 80, skirt: 26, column: 5.5, scorch: 1.45, rings: [ring(2.7, 0.75, 0, 0.5, 0.8)] },
  scatter: { ...CRACKER, tint: 0xfff0d0 },
  frag: { ...CRACKER, tint: 0xfff0d0 },
  trident: { ...CRACKER, tint: 0x7ab4ff },
  airburst: { ...CRACKER, tint: 0xb87aff },
  // spent mostly underground: a tall narrow jet of soil, little fire
  burrower: { flash: 0.8, light: 0.5, fire: 8, fireUp: 1.8, fireOut: 0.35, crown: 12, crownLinks: 7, crownUp: 1.9, crownOut: 0.4, clods: 46, trails: 2, embers: 22, column: 4.5, scorch: 1.1, rim: 0.5, rings: [ring(3, 0.8, 0, 0.7, 0.9, 0)] },
  mud: { flash: 0, light: 0, fire: 0, crown: 18, crownLinks: 6, crownUp: 0.85, crownOut: 1.2, clods: 64, trails: 0, embers: 0, skirt: 14, column: 0, scorch: 0, rim: 0, rings: [ring(1.7, 0.7, 0, 0.8, 0.9, 0)] },
  // skims: sparks and fire go out low and flat
  skipper: { tint: 0x5cf5b4, fireUp: 0.5, fireOut: 1.5, crownUp: 0.6, crownOut: 1.5, embers: 90, emberSpeed: 1.2, special: 'skim', rings: [ring(2.8, 0.5, 0, 0, 0.5, 0.9)] },
  ember: { flash: 1.6, light: 1, tint: 0xffb070, fire: 12, soot: 0.5, crown: 5, crownLinks: 3, clods: 6, trails: 0, embers: 90, skirt: 5, column: 2, scorch: 2, rim: 1.6, special: 'blobs' },
  napalm: { flash: 1.4, light: 1.1, tint: 0xffb070, fire: 14, fireUp: 0.5, fireOut: 1.6, soot: 0.6, crown: 0, clods: 0, trails: 0, embers: 60, skirt: 4, column: 2.5, scorch: 2, rim: 1.6, rings: [], special: 'sheet' },
  roller: { tint: 0x7ab4ff, fireOut: 1.35, fireUp: 0.7, crownOut: 1.3, rings: [ring(2.4, 0.45, 0, 0, 0.5, 1), ring(3.1, 0.7, 0.12, 0, 0.3, 0.7)] },
  seeker: { tint: 0xff6acb, flash: 1.9, embers: 80, rings: [ring(1.8, 0.35, 0, 0, 0.3, 1.2), ring(2.8, 0.55, 0.1, 0, 0.5, 0.8)] },
  // white-hot line and a narrow jet
  lance: { flash: 2.2, light: 1.4, tint: 0x62f5e2, fire: 9, fireUp: 2.2, fireOut: 0.3, fireSize: 0.8, soot: 0.35, crown: 6, crownUp: 1.5, crownOut: 0.45, clods: 12, trails: 0, embers: 110, emberSpeed: 1.6, skirt: 8, column: 1.6, scorch: 1.1, rim: 1.8, rings: [ring(2.8, 0.35, 0, 0, 0.3, 1.3)], special: 'line' },
  // no fire at all: the ground itself rolls away and dust jumps from the whole area
  quake: { flash: 0, light: 0.12, tint: 0xb890ff, fire: 0, crown: 14, crownLinks: 4, crownUp: 0.42, crownOut: 0.7, clods: 90, trails: 0, embers: 0, skirt: 40, column: 0, scorch: 0, rim: 0, rings: [ring(1.5, 1.5, 0, 3.6, 1, 0), ring(1.6, 1.6, 0.28, 2.8, 1, 0), ring(1.7, 1.8, 0.6, 1.9, 0.9, 0)], special: 'area' },
  mole: { flash: 0.7, light: 0.5, fire: 7, fireUp: 1.6, fireOut: 0.4, crown: 12, crownLinks: 6, crownUp: 1.7, crownOut: 0.6, clods: 60, trails: 2, embers: 20, column: 3.5, scorch: 1.1, rim: 0.5, rings: [ring(2.6, 0.8, 0, 1, 0.9, 0)], special: 'geyser' },
  // between a Heavy Slug and a Sunfall: a tall, full fireball over a wide crown, and a second ring after the first
  breaker: { flash: 1.7, light: 1.4, tint: 0xffd9a0, fire: 40, fireUp: 0.9, fireOut: 1.1, fireSize: 1.05, crown: 19, crownLinks: 5, crownUp: 0.9, crownOut: 1.3, clods: 80, trails: 10, embers: 110, skirt: 32, column: 7, scorch: 1.45, rim: 1.3, rings: [ring(2.6, 0.9, 0, 0.7, 0.9, 0.8), ring(3, 1.4, 0.3, 0, 0.5, 0.3)] },
  // a hard white point and a thin jet: it is made to go through, not to throw earth about
  piercer: { flash: 2.1, light: 1.2, tint: 0xc9a0ff, fire: 8, fireUp: 1.8, fireOut: 0.4, fireSize: 0.8, soot: 0.4, crown: 5, crownUp: 1.3, crownOut: 0.5, clods: 8, trails: 0, embers: 100, emberSpeed: 1.5, skirt: 6, column: 1.4, scorch: 1.1, rim: 1.6, rings: [ring(2.4, 0.3, 0, 0, 0.3, 1.2)] },
  dropshot: { tint: 0x9fd8ff, fireUp: 1.2, fireOut: 0.85, crownUp: 1.2, crownOut: 0.8 },
  // five of these in a row: earth thrown up and little fire in each
  furrow: { flash: 0.9, light: 0.5, fire: 6, fireOut: 0.6, soot: 0.7, crown: 9, crownLinks: 5, crownUp: 1.1, crownOut: 0.9, clods: 30, trails: 0, embers: 16, skirt: 10, column: 1.2, scorch: 1, rim: 0.4, rings: [ring(1.8, 0.5, 0, 0.5, 0.9, 0)] },
  // a shove, not a burst: hardly any fire or earth, and two wide rings running out along the ground
  shunt: { flash: 1.1, light: 0.6, tint: 0x7fb8ff, fire: 4, fireUp: 0.4, fireOut: 1.4, fireSize: 0.7, soot: 0.2, crown: 4, crownUp: 0.4, crownOut: 1.6, clods: 6, trails: 0, embers: 30, emberSpeed: 1.4, skirt: 34, column: 0, scorch: 0.3, rim: 0.2, rings: [ring(3.4, 0.5, 0, 0.6, 1, 0.9), ring(3.8, 0.8, 0.14, 0, 0.6, 0.5)] },
  // a buried charge going up: a Heavy Slug's thump with more earth, in the red of its warning ring
  slowfuse: { flash: 1.5, light: 1.3, tint: 0xff7a5a, fire: 36, fireUp: 1, fireOut: 1, fireSize: 1.1, crown: 20, crownLinks: 6, crownUp: 1.2, crownOut: 1.3, clods: 80, trails: 9, embers: 90, skirt: 26, column: 6, scorch: 1.45, rings: [ring(2.7, 0.8, 0, 0.5, 0.8, 0.6)] },
  sunfall: { flash: 2, light: 1.6, tint: 0xfff0d0, fire: 46, fireUp: 0.9, fireOut: 1.05, fireSize: 1, crown: 18, crownLinks: 4, crownUp: 0.7, crownOut: 1.1, clods: 90, trails: 12, embers: 140, skirt: 40, column: 9, scorch: 1.4, rim: 1.6, rings: [ring(2.6, 1.3, 0, 1, 1, 1), ring(3.2, 2.2, 0.45, 0, 0.7, 0.3)], special: 'cap' },
}

export function recipeFor(kind: ShellKind, r: number, wet: boolean, low: boolean): Recipe {
  const c: Recipe = { ...BASE, ...KINDS[kind] }
  if (wet) {
    // the sea swallows the earth and most of the fire, and answers with white water
    const quiet = c.fire === 0
    c.spout = Math.round(16 + Math.min(20, r * 0.7))
    c.mist = Math.round(12 + Math.min(18, r * 0.6))
    c.fire = quiet ? 0 : Math.round(c.fire * 0.22)
    c.soot = 0.2
    c.fireSize *= 0.7
    c.flash *= 0.7
    c.light *= 0.6
    c.crown = c.clods = c.trails = c.skirt = c.column = c.scorch = c.rim = 0
    c.embers = Math.round(c.embers * 0.3)
    c.rings = []
    if (c.special !== 'line' && c.special !== 'cap') c.special = 'none'
  }
  if (low) {
    const half = (n: number) => Math.ceil(n * 0.5)
    for (const k of ['fire', 'crown', 'skirt', 'spout', 'mist'] as const) c[k] = half(c[k])
    for (const k of ['clods', 'trails', 'embers'] as const) c[k] = Math.floor(c[k] / 2)
    c.column *= 0.6
  }
  return c
}
