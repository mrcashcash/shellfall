import type { ItemId, WeaponId } from './types'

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
  slug: w('slug', 'Slug', 0, Infinity, 7, 26, 4, 'Standard shell. Never runs out.'),
  heavy: w('heavy', 'Heavy Slug', 400, 3, 12, 44, 7, 'A bigger shell with a bigger bang.'),
  scatter: w('scatter', 'Scatter Pack', 700, 2, 6, 22, 3, 'Splits into five at the top of its arc.'),
  burrower: w('burrower', 'Burrower', 500, 3, 5, 30, 12, 'Drills a narrow, deep shaft.'),
  mud: w('mud', 'Mudslinger', 300, 3, 11, 0, -9, 'Throws up a hill. Build cover or wall off a rival.'),
  skipper: w('skipper', 'Skipper', 600, 3, 8, 34, 4, 'Bounces twice, then goes off.'),
  ember: w('ember', 'Ember Pot', 800, 2, 4, 10, 0, 'Fire that runs downhill and keeps burning.'),
  roller: w('roller', 'Roller', 600, 3, 9, 40, 5, 'Rolls downhill until it finds something.'),
  airburst: w('airburst', 'Airburst', 900, 2, 6, 16, 3, 'Bursts overhead and rains seven fragments.'),
  trident: w('trident', 'Trident', 650, 2, 6, 24, 3, 'Three shells side by side. Hard to dodge, easy to waste.'),
  seeker: w('seeker', 'Seeker', 900, 2, 6, 34, 3, 'Steers toward the nearest tank as it comes down.'),
  lance: w('lance', 'Lance', 700, 3, 5, 45, 3, 'Fast and flat. Ignores the wind.'),
  quake: w('quake', 'Quake', 1000, 1, 30, 20, 13, 'Drops the ground across a wide area.'),
  sunfall: w('sunfall', 'Sunfall', 2500, 1, 32, 95, 18, 'Ends arguments. Stand well back.'),
}

/** What each of the four tank bodies brings to a round, in the order the lobby lists them. */
export const BODIES = [
  { name: 'Wedge', hp: 100, fuel: 0, chutes: 0, desc: 'All-rounder. 100 hull.' },
  { name: 'Crawler', hp: 112, fuel: 0, chutes: 0, desc: 'Heavy armour. 112 hull.' },
  { name: 'Hover', hp: 95, fuel: 25, chutes: 0, desc: 'Free fuel every round. 95 hull.' },
  { name: 'Walker', hp: 96, fuel: 0, chutes: 1, desc: 'Sure-footed: one fall each round costs nothing. 96 hull.' },
] as const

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
  repair: { id: 'repair', name: 'Repair Kit', price: 400, pack: 1, desc: 'Restores 40 hull at the start of your turn once you are badly hurt.' },
}

export const ITEM_IDS = Object.keys(ITEMS) as ItemId[]

export const SHIELD_POINTS = 60
export const FUEL_UNITS = 30
export const REPAIR_POINTS = 40
export const FIRE_DAMAGE = 18
/** the most ground one ember pot can set alight */
export const FIRE_CELLS = 60
