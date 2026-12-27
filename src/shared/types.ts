import type { Shooting } from './shooting'
// y is up. The world is WORLD x WORLD units, centred on the origin.
export type Vec3 = { x: number; y: number; z: number }

export type WeaponId =
  | 'slug' | 'heavy' | 'scatter' | 'burrower' | 'mud' | 'skipper'
  | 'ember' | 'roller' | 'airburst' | 'lance' | 'quake' | 'sunfall' | 'seeker' | 'trident' | 'napalm' | 'mole' | 'smoke' | 'magnet'
  | 'breaker' | 'piercer' | 'dropshot' | 'furrow'
  | 'shunt' | 'slowfuse' | 'sapper' | 'minelayer' | 'mire' | 'patch'
export type UpgradeId = 'armour' | 'barrel' | 'tracks' | 'loader' | 'ward' | 'mender' | 'sight' | 'lining' | 'detector'
export type ItemId = 'shield' | 'chute' | 'fuel' | 'repair' | 'teleport' | 'calm' | 'decoy' | 'mine' | 'flare' | 'discharger' | 'cell' | 'insurance' | 'spotting'
/** gear that is used by hand during a turn */
export type GearId = 'teleport' | 'calm' | 'decoy' | 'mine' | 'flare' | 'discharger' | 'cell' | 'spotting'
export type MapId = 'hills' | 'islands' | 'canyon' | 'plains' | 'peaks'
/** A buried mine. Only its owner's side is told where it is. */
export interface Mine { id: number; x: number; z: number; by: string; /** false for a mine a Minelayer has just sown: it goes off under nobody until its layer's turn is over */ armed?: boolean; /** custom mine damage */ damage?: number; blast?: number; trigger?: number; /** set on what one viewer is told: the other side's mine, found by that viewer's mine detector */ foe?: true }
/** A Slow Fuse lying where it landed, for all to see. It goes off as its owner's next turn begins. */
export interface Charge { id: number; x: number; z: number; r: number; by: string }
/** The shells that come to rest without a blast of their own, and say so with a `drop` event. */
export type DropKind = 'slowfuse' | 'sapper' | 'minelayer' | 'patch'
/** `frag` is a piece of a shell that split; `spotting` is the harmless shell of a Spotting Round */
export type ShellKind = WeaponId | 'frag' | 'spotting'
export type FieldKind = 'smoke' | 'magnet' | 'bog'
/** A building: a box standing on the ground that stops shells until it is knocked down. */
export interface Struct { id: number; kind: 'tower' | 'wall'; x: number; z: number; /** height of its base */ y: number; w: number; d: number; h: number; hp: number; max: number }
export type Weather = 'clear' | 'rain' | 'storm' | 'fog'
/** Something a shell leaves on the ground for a few turns. */
export interface Field { kind: FieldKind; x: number; y: number; z: number; r: number; turnsLeft: number }

/** n x n height samples, index z*n+x, spaced `cell` world units apart. */
export interface Terrain { n: number; cell: number; h: Float32Array }

export interface Tank {
  id: string
  pos: Vec3
  hp: number
  /** full hull for this tank's body; 100 when absent */
  max?: number
  /** a practice target on the range: nobody's tank, it just stands there */
  target?: boolean
  /** how much faster its shells leave the barrel; 1 when absent */
  barrel?: number
  /** level of its tracks; 0 when absent */
  tracks?: number
  /** level of its heat lining; 0 when absent */
  lining?: number
  shield: number
  chutes: number
  fuel: number
  /** the fuel it began the round with, in the modes that refill it turn by turn */
  tankful?: number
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
  /** it has driven, jumped or been shoved since the round began */
  moved?: boolean
}

export interface Player {
  id: string
  name: string
  color: number
  /** which of the eight bodies, as BODIES lists them */
  body: number
  /** paint scheme, 0..6 (0 or missing = plain); looks only */
  paint?: number
  /** what stands on the turret, 0..2, and what runs along the sides, 0..2 (0 or missing = standard); looks only */
  top?: number
  gear?: number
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
  /** levels bought, kept for the whole match */
  upgrades?: Partial<Record<UpgradeId, number>>
  /** what was bought at this supply stop, oldest first, with the price paid: what can still be taken back */
  bought?: { item: string; price: number }[]
  /** this round so far: damage dealt to others, kills, and money gained (set when the round ends) */
  roundDmg?: number
  roundKills?: number
  roundEarned?: number
  /** this round: who knocked them out, when it was someone else; and what their insurance paid for it (set when the round ends) */
  outBy?: string
  roundPaid?: number
  /** turns in a row that ended on the clock with nothing done */
  idle?: number
  /** whole-match totals, for the results screen */
  stats?: { shots: number; hits: number; dmg: number; best: number; crates: number }
  /** the same match in more detail, for the player's lifetime shooting record */
  shooting?: Shooting
  /** this round: aimed shots since the last hit, and the enemies already found */
  ranging?: { n: number; found: string[] }
  /** money held when the round began; used to work out roundEarned */
  roundBank?: number
  /** set for a logged-in player: the money their account holds, as the room last knew it */
  bank?: number
  /** set for a logged-in player, whatever their account holds: only they may buy in the supply stop before the first round */
  member?: true
  /** the money they began this match with, when the match draws on their bank: what they hold above or below it is won or lost */
  stake?: number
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
  /** dur: how many times round the table it burns */
  | { k: 'fire'; t: number; cells: number[]; dur: number }
  | { k: 'bolt'; t: number; pos: Vec3 }
  | { k: 'struct'; t: number; id: number; hp: number }
  | { k: 'collapse'; t: number; id: number }
  | { k: 'field'; t: number; kind: FieldKind; pos: Vec3; r: number }
  | { k: 'hit'; t: number; tank: string; dmg: number; hp: number; shield: number; by: string; /** the shell landed on the tank itself */ direct?: boolean; /** it went through a shield that was up, and left it as it was */ pierce?: boolean }
  | { k: 'fall'; t: number; tank: string; to: Vec3; chute: boolean }
  /** a Shunt slid this tank along the ground to here; any fall from where it ends up comes after */
  | { k: 'shove'; t: number; tank: string; to: Vec3 }
  /** a shell that has no blast of its own came to rest: a Slow Fuse lying there, a Sapper Charge or a Patch Round going off, a Minelayer sowing. */
  | { k: 'drop'; t: number; kind: DropKind; pos: Vec3; r: number }
  /** a Patch Round put this much hull back */
  | { k: 'mend'; t: number; tank: string; gain: number; hp: number }
  | { k: 'death'; t: number; tank: string; by: string }
  /** a Spotting Round came down here, and did nothing */
  | { k: 'spot'; t: number; pos: Vec3 }
  | { k: 'miss'; t: number }
