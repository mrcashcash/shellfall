import type { UpgradeId, ItemId, WeaponId } from './types'

export interface WeaponDef {
  id: WeaponId
  name: string
  /** price of one pack; 0 = free */
  price: number
  /** shots per pack; Infinity = never runs out */
  pack: number
  /** blast radius */
  blast: number
  /** damage at the centre of the blast */
  dmg: number
  /** crater depth; negative raises ground instead */
  dig: number
  desc: string
}

const w = (id: WeaponId, name: string, price: number, pack: number, blast: number, dmg: number, dig: number, desc: string): WeaponDef =>
  ({ id, name, price, pack, blast, dmg, dig, desc })

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  slug: w('slug', 'Slug', 0, Infinity, 7, 34, 4, 'Standard shell. Never runs out.'),
  heavy: w('heavy', 'Heavy Slug', 500, 3, 12, 44, 7, 'A bigger shell with a bigger bang.'),
  scatter: w('scatter', 'Scatter Pack', 700, 2, 6, 22, 3, 'Splits into five at the top of its arc, strung out along your line of fire. Forgives a little too much power, or too little.'),
  burrower: w('burrower', 'Burrower', 500, 3, 5, 38, 12, 'Drills a narrow, deep shaft.'),
  mud: w('mud', 'Mudslinger', 300, 3, 11, 0, -9, 'Throws up a hill. Build cover or wall off a rival.'),
  skipper: w('skipper', 'Skipper', 600, 3, 8, 38, 4, 'Bounces twice, then goes off.'),
  ember: w('ember', 'Ember Pot', 800, 2, 4, 10, 0, 'Fire that runs downhill and pools wide in low ground. Burns until the turn comes back round.'),
  roller: w('roller', 'Roller', 600, 3, 9, 40, 5, 'Rolls downhill until it finds something.'),
  airburst: w('airburst', 'Airburst', 900, 2, 6, 16, 3, 'Bursts overhead and rains seven fragments.'),
  trident: w('trident', 'Trident', 650, 2, 6, 30, 3, 'Three shells in a row across your line of fire. Forgives a bearing that is a little off.'),
  seeker: w('seeker', 'Seeker', 900, 2, 6, 40, 3, 'Steers toward the nearest tank as it comes down.'),
  lance: w('lance', 'Lance', 700, 3, 5, 45, 3, 'Fast and flat. Ignores the wind.'),
  quake: w('quake', 'Quake', 700, 1, 30, 20, 13, 'Drops the ground across a wide area.'),
  napalm: w('napalm', 'Napalm Strip', 850, 2, 4, 8, 0, 'A line of fire along the way the shell was flying, up any slope. Burns twice as long as an Ember Pot.'),
  mole: w('mole', 'Mole', 900, 2, 6, 40, 4, 'Digs in where it lands and comes up under the nearest tank.'),
  smoke: w('smoke', 'Smoke', 300, 2, 12, 0, 0, 'A cloud that hides whoever stands in it. Bots aim badly into it.'),
  magnet: w('magnet', 'Magnet', 500, 1, 30, 0, 0, 'Stuck in the ground, it drags passing shells off course. Everyone\'s.'),
  breaker: w('breaker', 'Breaker', 1400, 1, 20, 65, 10, 'A large shell with a wide blast.'),
  piercer: w('piercer', 'Piercer', 600, 2, 4, 30, 2, 'Goes through a shield as if it were not there.'),
  dropshot: w('dropshot', 'Dropshot', 600, 3, 7, 36, 4, 'Stops at the top of its arc and falls straight down.'),
  furrow: w('furrow', 'Furrow', 450, 2, 5, 20, 9, 'Cuts a trench along the way the shell was flying.'),
  shunt: w('shunt', 'Shunt', 650, 2, 10, 12, 0, 'Little damage. Shoves every tank near it away from the blast.'),
  slowfuse: w('slowfuse', 'Slow Fuse', 700, 2, 14, 60, 8, 'Lies where it lands and goes off as your next turn begins. Everyone can see it.'),
  sapper: w('sapper', 'Sapper Charge', 300, 2, 14, 0, 0, 'Sets off every mine it reaches and puts out every fire. Harmless otherwise.'),
  minelayer: w('minelayer', 'Minelayer', 700, 1, 8, 0, 0, 'Sows three mines where it lands. They arm when your turn ends.'),
  mire: w('mire', 'Mire', 400, 2, 12, 0, 0, 'Leaves a bog. Nothing drives out of it for two rounds.'),
  patch: w('patch', 'Patch Round', 500, 2, 8, 0, 0, 'Mends 30 hull on every tank it reaches. Friend or not.'),
  sunfall: w('sunfall', 'Sunfall', 2500, 1, 32, 95, 18, 'Ends arguments. Stand well back.'),
}

/** What each of the eight tank bodies brings to a round, in the order the lobby lists them. */
export const BODIES = [
  { id: 'wedge', name: 'Wedge', hp: 100, fuel: 0, chutes: 0, shield: 0, mend: 0, drive: 0, desc: 'All-rounder. 100 hull.' },
  { id: 'crawler', name: 'Crawler', hp: 106, fuel: 0, chutes: 0, shield: 0, mend: 0, drive: 1, desc: 'Heavy armour. 106 hull.' },
  { id: 'hover', name: 'Hover', hp: 95, fuel: 25, chutes: 0, shield: 0, mend: 0, drive: 2, desc: 'Free fuel every round. 95 hull.' },
  { id: 'walker', name: 'Walker', hp: 96, fuel: 0, chutes: 1, shield: 0, mend: 0, drive: 3, desc: 'Sure-footed: one fall each round costs nothing. 96 hull.' },
  { id: 'bulwark', name: 'Bulwark', hp: 92, fuel: 0, chutes: 0, shield: 25, mend: 0, drive: 0, desc: 'Raises a 25-point shield every round. 92 hull.' },
  { id: 'rover', name: 'Rover', hp: 90, fuel: 15, chutes: 1, shield: 0, mend: 0, drive: 1, desc: 'A little fuel and one free fall every round. 90 hull.' },
  { id: 'manta', name: 'Manta', hp: 88, fuel: 45, chutes: 0, shield: 0, mend: 0, drive: 2, desc: 'The most free fuel of any tank. 88 hull.' },
  { id: 'strider', name: 'Strider', hp: 94, fuel: 0, chutes: 0, shield: 0, mend: 2, drive: 3, desc: 'Mends 2 hull at the start of each of its turns. 94 hull.' },
] as const
/** how a body gets about: 0 tracks, 1 wheels, 2 a cushion of air, 3 legs */
export const driveOf = (body: number): 0 | 1 | 2 | 3 => (BODIES[body] ?? BODIES[0]).drive

export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[]

export interface ItemDef { id: ItemId; name: string; price: number; pack: number; desc: string }

export const ITEMS: Record<ItemId, ItemDef> = {
  shield: { id: 'shield', name: 'Shield', price: 500, pack: 1, desc: 'Absorbs 60 damage before your hull takes any.' },
  chute: { id: 'chute', name: 'Parachute', price: 200, pack: 2, desc: 'Cancels the damage from one fall.' },
  fuel: { id: 'fuel', name: 'Fuel', price: 150, pack: 1, desc: 'Drive 30 units during your turns.' },
  teleport: { id: 'teleport', name: 'Teleport', price: 600, pack: 1, desc: 'Jump to any dry, open spot on the map. Does not end your turn.' },
  calm: { id: 'calm', name: 'Still Air', price: 250, pack: 2, desc: 'No wind at all for the rest of your turn.' },
  decoy: { id: 'decoy', name: 'Decoy', price: 450, pack: 1, desc: 'A dummy of your tank, set up nearby to draw fire.' },
  mine: { id: 'mine', name: 'Mine', price: 350, pack: 2, desc: 'Buried where you stand. Goes off under the next enemy to come close.' },
  flare: { id: 'flare', name: 'Supply Flare', price: 450, pack: 1, desc: 'Calls a crate down near you. Anyone can shoot it open.' },
  discharger: { id: 'discharger', name: 'Smoke Discharger', price: 250, pack: 1, desc: 'Smoke on your own position. Does not end your turn.' },
  cell: { id: 'cell', name: 'Shield Cell', price: 450, pack: 1, desc: 'Raises a fresh 40-point shield on your turn. Does not end it.' },
  spotting: { id: 'spotting', name: 'Spotting Round', price: 200, pack: 2, desc: 'One harmless shell to see where it lands. Does not end your turn.' },
  insurance: { id: 'insurance', name: 'Insurance', price: 300, pack: 1, desc: 'Pays $600 if you are knocked out this round. Lapses either way.' },
  repair: { id: 'repair', name: 'Repair Kit', price: 400, pack: 1, desc: 'Restores 40 hull at the start of your turn once you are badly hurt.' },
}

export const ITEM_IDS = Object.keys(ITEMS) as ItemId[]

export const SHIELD_POINTS = 60
export const FUEL_UNITS = 30
export const REPAIR_POINTS = 40
/** the shield a Shield Cell raises, if the tank's own was less */
export const CELL_POINTS = 40
/** what Insurance pays its holder for being knocked out by someone else */
export const INSURANCE_PAYOUT = 600
export const FIRE_DAMAGE = 18
/** the most ground one ember pot can set alight */
export const FIRE_CELLS = 60
/** how many times round the table a Napalm Strip burns; an Ember Pot's pool burns once round */
export const NAPALM_BURN = 2
/** a Scatter Pack's fragments: how many, how much faster or slower each next one flies than the middle one, and how far to the side they may stray */
export const SCATTER_PIECES = 5
export const SCATTER_STEP = 0.07
export const SCATTER_SIDE = 0.03
/** how far to either side of the middle one a Trident's outer shells leave the barrel, in radians: they part as they fly */
export const TRIDENT_FAN = 0.085
/** how many craters a Furrow cuts, the first where it lands and the rest one blast radius apart beyond it */
export const FURROW_CUTS = 5
/** the furthest a Shunt slides a tank: one standing right at the blast. Further out it is less, down to nothing at the edge */
export const SHUNT_SLIDE = 10
/** how many mines a Minelayer sows, and how far from where it lands */
export const SOWN_MINES = 3
export const SOWN_RING = 6
/** the hull a Patch Round puts back on each tank it reaches */
export const PATCH_POINTS = 30

export interface UpgradeDef { id: UpgradeId; name: string; desc: string; /** price of each level in turn */ prices: number[]; /** what one level adds */ step: number }
/** Bought in the shop, kept until the match ends. */
export const UPGRADES: Record<UpgradeId, UpgradeDef> = {
  armour: { id: 'armour', name: 'Armour plate', desc: '{n} more hull each round, per level.', prices: [400, 700, 1100], step: 12 },
  barrel: { id: 'barrel', name: 'Long barrel', desc: 'Shells leave {pct}% faster per level, so the same power reaches further.', prices: [350, 600, 950], step: 0.07 },
  tracks: { id: 'tracks', name: 'Wide tracks', desc: '{fuel} fuel each round and a {pct}% fuel discount per level. Also climbs steeper ground.', prices: [250, 450, 700], step: 0.25 },
  loader: { id: 'loader', name: 'Loader', desc: '{n} Heavy Slugs each round, per level.', prices: [350, 600, 900], step: 1 },
  ward: { id: 'ward', name: 'Shield capacitor', desc: 'The shield you start a round with absorbs {n} more damage, per level: one you bought or one your tank raises itself.', prices: [300, 500, 800], step: 20 },
  mender: { id: 'mender', name: 'Field repairs', desc: 'Mends {n} hull at the start of each of your turns, per level.', prices: [450, 800, 1200], step: 4 },
  lining: { id: 'lining', name: 'Heat lining', desc: 'Fire does {n} less to you, per level.', prices: [300, 500, 800], step: 5 },
  detector: { id: 'detector', name: 'Mine detector', desc: 'Shows enemy mines within {n} units of your tank, per level.', prices: [350, 600], step: 30 },
  sight: { id: 'sight', name: 'Rangefinder', desc: 'Shows another {pct}% of the shell’s flight per level.', prices: [300, 550, 850], step: 0.1 },
}
export const UPGRADE_IDS = Object.keys(UPGRADES) as UpgradeId[]
/** fuel that each level of wide tracks puts in the tank every round */
export const TRACK_FUEL = 8
/** the arc a new player sees on the first shot of their first match, and how much shorter it gets with each shot after */
export const AID_ARC = 0.45
export const AID_FADE = 0.1
/**
 * How much of a shell's flight the aiming arc shows, for this many rangefinder levels. A player in their first match
 * passes how many shots they have fired in it, and sees a longer arc that shortens to the usual one by the fourth shot.
 */
export function arcShare(sight = 0, firstShots?: number, step = UPGRADES.sight.step): number {
  const usual = 0.15 + step * sight
  return firstShots !== undefined && Number.isFinite(firstShots) ? Math.max(usual, AID_ARC - AID_FADE * Math.max(0, firstShots)) : usual
}
/** a shell that lands on a tank itself does this much more to it, and pays its gunner this much on top; fragments do not count */
export const DIRECT_DAMAGE = 1.3
export const DIRECT_CASH = 150
