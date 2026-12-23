// y is up. The world is WORLD x WORLD units, centred on the origin.
export type Vec3 = { x: number; y: number; z: number }

export type WeaponId =
  | 'slug' | 'heavy' | 'scatter' | 'burrower' | 'mud' | 'skipper'
  | 'ember' | 'roller' | 'airburst' | 'lance' | 'quake' | 'sunfall' | 'seeker' | 'trident'
export type ItemId = 'shield' | 'chute' | 'fuel' | 'repair' | 'teleport' | 'calm' | 'decoy' | 'mine'
/** gear that is used by hand during a turn */
export type GearId = 'teleport' | 'calm' | 'decoy' | 'mine'
export type MapId = 'hills' | 'islands' | 'canyon' | 'plains' | 'peaks'
/** A buried mine. Only its owner's side is told where it is. */
export interface Mine { id: number; x: number; z: number; by: string }
export type ShellKind = WeaponId | 'frag'

/** n x n height samples, index z*n+x, spaced `cell` world units apart. */
export interface Terrain { n: number; cell: number; h: Float32Array }

export interface Tank {
  id: string
  pos: Vec3
  hp: number
  /** full hull for this tank's body; 100 when absent */
  max?: number
  shield: number
  chutes: number
  fuel: number
  alive: boolean
  /** radians, 0 = +x, turning toward +z */
  heading: number
  /** degrees above the horizon */
  elevation: number
  power: number
  weapon: WeaponId
  /** shots fired this round; bots range in with each one */
  shots?: number
  /** set on a dummy tank: the id of the player who put it there */
  decoy?: string
}

export interface Player {
  id: string
  name: string
  color: number
  body: 0 | 1 | 2 | 3
  /** 0 = human, 1..3 = bot skill */
  bot: 0 | 1 | 2 | 3
  connected: boolean
  /** which side, when the match is played in teams */
  team?: 0 | 1
  money: number
  score: number
  kills: number
  ammo: Record<WeaponId, number>
  items: Record<ItemId, number>
  /** this round so far: damage dealt to others, kills, and money gained (set when the round ends) */
  roundDmg?: number
  roundKills?: number
  roundEarned?: number
  /** turns in a row that ended on the clock with nothing done */
  idle?: number
  /** whole-match totals, for the results screen */
  stats?: { shots: number; hits: number; dmg: number; best: number; crates: number }
  /** money held when the round began; used to work out roundEarned */
  roundBank?: number
}

/** A supply crate lying on the ground at (x, z). */
export interface Crate { id: number; x: number; z: number }
/** A crate won during a shot: `t` is when in the shot's timeline, `text` what was in it. */
export interface Pickup { t: number; id: number; by: string; text: string }

export interface Aim { heading: number; elevation: number; power: number; weapon: WeaponId }

export type SimEvent =
  /** a shell's flight: flat xyz samples every `dt` seconds starting at `t` */
  | { k: 'path'; t: number; id: number; kind: ShellKind; dt: number; pts: number[] }
  | { k: 'blast'; t: number; pos: Vec3; r: number; kind: ShellKind }
  /** new heights for a w x d patch of the grid starting at (x0,z0) */
  | { k: 'terrain'; t: number; x0: number; z0: number; w: number; d: number; h: number[] }
  | { k: 'fire'; t: number; cells: number[]; dur: number }
  | { k: 'hit'; t: number; tank: string; dmg: number; hp: number; shield: number; by: string }
  | { k: 'fall'; t: number; tank: string; to: Vec3; chute: boolean }
  | { k: 'death'; t: number; tank: string; by: string }
  | { k: 'miss'; t: number }
