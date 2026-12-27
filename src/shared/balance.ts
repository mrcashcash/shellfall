import { CAPTURE_POINTS, CATCH_UP, CHUTE_MIN_DMG, DECOY_HP, DECOY_RANGE, FLARE_RANGE, GRAVITY, HILL_POINTS, KILL_BONUS, MINE_BLAST, MINE_DAMAGE, MINE_TRIGGER, MONEY_PER_DMG, RANGE_SHOT_BONUS, RANGE_TARGET_POINTS, ROUND_STIPEND, SMOKE_ROUNDS, SURVIVE_BONUS, WIND_GUST, WIND_MAX } from './constants'
import { MAPS, MAP_DESCRIPTIONS, MAP_NAMES } from './maps'
import { BOT_DIFFICULTIES, botFields, type BotDifficulty, type BotOverrides } from './botProfiles'
import { MODES, MODE_DESC, MODE_NAMES, type Mode } from './modes'
import type { ItemId, MapId, UpgradeId, WeaponId } from './types'
import { BODIES, CELL_POINTS, DIRECT_CASH, FIRE_DAMAGE, FUEL_UNITS, INSURANCE_PAYOUT, ITEMS, ITEM_IDS, PATCH_POINTS, REPAIR_POINTS, SHIELD_POINTS, TRACK_FUEL, UPGRADES, UPGRADE_IDS, WEAPONS, WEAPON_IDS } from './weapons'

type Values = Record<string, number>
type TankBody = (typeof BODIES)[number]
type TankId = TankBody['id']
export interface Balance {
  weapons?: Partial<Record<WeaponId, Values>>
  upgrades?: Partial<Record<UpgradeId, Values>>
  gear?: Partial<Record<ItemId, Values>>
  tanks?: Partial<Record<TankId, Values>>
  maps?: Partial<Record<MapId, Values>>
  modes?: Partial<Record<Mode, Values>>
  bots?: BotOverrides
}

type Field = { key: string; label: string; value: number; min: number; max: number; step: number; inherit?: true; money?: true; category?: string; toggle?: true }
const field = (key: string, label: string, value: number, max: number, min = 0, step = 1): Field => ({ key, label, value, min, max, step })
const price = (key: string, label: string, value: number) => field(key, label, value, 9_999_999)

const noBlastDamage: readonly WeaponId[] = ['smoke', 'magnet', 'mire', 'sapper', 'patch', 'minelayer']

const weaponFields = (id: WeaponId): Field[] => {
  const w = WEAPONS[id], fields: Field[] = []
  if (id !== 'slug') fields.push(price('price', 'Pack price', w.price), field('pack', 'Shots per pack', w.pack, 100, 1))
  if (!noBlastDamage.includes(id)) fields.push(field('dmg', 'Damage at blast centre', w.dmg, 1000))
  if (id !== 'minelayer') fields.push(field('blast', noBlastDamage.includes(id) ? 'Effect radius' : 'Blast radius', w.blast, 80, 1))
  if (!noBlastDamage.includes(id)) fields.push(field('dig', 'Crater depth (negative raises ground)', w.dig, 40, -40))
  if (id === 'ember' || id === 'napalm') fields.push(field('effect', 'Burn damage per tick', FIRE_DAMAGE, 1000))
  if (id === 'patch') fields.push(field('effect', 'Hull restored per tank', PATCH_POINTS, 1000))
  if (id === 'minelayer') fields.push(field('effect', 'Damage at each mine’s centre', MINE_DAMAGE, 1000))
  return fields
}

const upgradeEffect: Record<UpgradeId, [label: string, max: number, step?: number]> = {
  armour: ['Extra hull per level', 200],
  barrel: ['Shot speed bonus per level (0.07 = 7%)', 0.5, 0.001],
  tracks: ['Fuel discount per level (0.25 = 25%)', 0.33, 0.001],
  loader: ['Heavy Slugs per round per level', 20],
  ward: ['Extra shield per level', 200],
  mender: ['Hull restored per turn per level', 100],
  lining: ['Burn damage blocked per level', 100],
  detector: ['Detection radius per level', 100],
  sight: ['Extra share of trajectory shown per level (0.10 = 10%)', 0.28, 0.001],
}

const upgradeFields = (id: UpgradeId): Field[] => {
  const u = UPGRADES[id], [label, max, step] = upgradeEffect[id]
  const fields = [...u.prices.map((n, i) => price(`price${i + 1}`, `Level ${i + 1} price`, n)), field('step', label, u.step, max, 0, step)]
  if (id === 'tracks') fields.push(field('fuel', 'Free fuel per round per level', TRACK_FUEL, 200))
  return fields
}

const gearEffects = {
  shield: { points: field('points', 'Shield strength', SHIELD_POINTS, 1000, 1) },
  chute: { threshold: field('threshold', 'Minimum fall damage to deploy', CHUTE_MIN_DMG, 100, 1) },
  fuel: { units: field('units', 'Fuel units per purchase', FUEL_UNITS, 1000, 1) },
  repair: {
    points: field('points', 'Hull restored', REPAIR_POINTS, 1000, 1),
    threshold: field('threshold', 'Missing hull needed to trigger', REPAIR_POINTS, 500, 1),
  },
  teleport: { range: field('range', 'Maximum range (0 means anywhere on the map)', 0, 400) },
  calm: { percent: field('percent', 'Wind reduction percent', 100, 100, 1) },
  decoy: { points: field('points', 'Decoy hull', DECOY_HP, 1000, 1), range: field('range', 'Placement range', DECOY_RANGE, 400, 8) },
  mine: {
    damage: field('damage', 'Damage at blast centre', MINE_DAMAGE, 1000),
    blast: field('blast', 'Blast radius', MINE_BLAST, 80, 1),
    trigger: field('trigger', 'Trigger radius', MINE_TRIGGER, 20, 0.5, 0.5),
  },
  flare: { range: field('range', 'Placement range', FLARE_RANGE, 400, 8) },
  discharger: {
    radius: field('radius', 'Smoke radius (0 uses the Smoke shell radius)', 0, 80),
    rounds: field('rounds', 'Smoke duration (times around the turn order)', SMOKE_ROUNDS, 10, 1),
  },
  cell: { points: field('points', 'Shield strength', CELL_POINTS, 1000, 1) },
  spotting: { limit: field('limit', 'Maximum spotting shots per turn', 1, 5, 1) },
  insurance: { payout: field('payout', 'Knockout payout', INSURANCE_PAYOUT, 100_000) },
} satisfies Record<ItemId, Record<string, Field>>

function gearFields(id: ItemId): Field[] {
  const def = ITEMS[id]
  const fields = [price('price', id === 'fuel' ? 'Price per purchase' : 'Pack price', def.price)]
  if (id !== 'fuel') fields.push(field('pack', 'Items per pack', def.pack, 100, 1))
  return [...fields, ...Object.values(gearEffects[id])]
}

function tankFields(tank: TankBody): Field[] {
  return [
    field('hp', 'Starting hull', tank.hp, 500, 1),
    field('fuel', 'Starting fuel', tank.fuel, 1000),
    field('shield', 'Starting shield', tank.shield, 500),
    field('chutes', 'Free fall saves per round', tank.chutes, 20),
    field('mend', 'Hull restored at the start of each turn', tank.mend, 100),
  ]
}

const mapFields = [
  field('gravity', 'Base shell gravity', GRAVITY, 90, 10, 0.1),
  field('windMax', 'Base maximum wind strength', WIND_MAX, 20, 0, 0.1),
  field('windGust', 'Base wind strength change per turn', WIND_GUST, 10, 0, 0.1),
]

const BASE_MODE_REWARDS = {
  damageCash: MONEY_PER_DMG, directCash: DIRECT_CASH, knockoutCash: KILL_BONUS, surviveCash: SURVIVE_BONUS,
  roundCash: ROUND_STIPEND, catchUpCash: CATCH_UP, knockoutScore: 100, surviveScore: 50,
  hillCash: HILL_POINTS, hillScore: HILL_POINTS, captureCash: CAPTURE_POINTS, captureScore: CAPTURE_POINTS,
  rangeTargetScore: RANGE_TARGET_POINTS, unusedShotScore: RANGE_SHOT_BONUS,
}

const modeSetupFields: Field[] = [
  { ...field('rounds', 'Round count', 5, 10, 1), inherit: true },
  { ...field('turnSecs', 'Turn time in seconds', 40, 180, 10), inherit: true },
  { ...field('cash', 'Starting cash', 1500, 100_000), inherit: true, money: true },
]

function reward(key: keyof typeof BASE_MODE_REWARDS, label: string, max: number): Field {
  return { ...field(key, label, BASE_MODE_REWARDS[key], max), ...(key.endsWith('Cash') ? { money: true } : {}) }
}

function modeFields(id: Mode): Field[] {
  const fields = [
    ...modeSetupFields,
    reward('damageCash', 'Cash per damage dealt', 100),
    reward('directCash', 'Direct hit cash bonus', 10_000),
    reward('knockoutCash', 'Knockout cash', 10_000),
    id === 'range' ? reward('rangeTargetScore', 'Score per target destroyed', 10_000) : reward('knockoutScore', 'Knockout score', 10_000),
    reward('surviveCash', 'Cash for surviving a won round', 10_000),
    reward('surviveScore', 'Score for surviving a won round', 10_000),
    reward('roundCash', 'Cash paid to everyone each round', 10_000),
    reward('catchUpCash', 'Catch-up cash per place behind first (up to four places)', 10_000),
  ]
  if (id === 'hill') fields.push(reward('hillCash', 'Hill cash per turn', 10_000), reward('hillScore', 'Hill score per turn', 10_000))
  if (id === 'flag') fields.push(reward('captureCash', 'Cash per crate returned', 10_000), reward('captureScore', 'Score per crate returned', 10_000))
  if (id === 'range') fields.push(reward('unusedShotScore', 'Score per unused shot when all targets are cleared', 10_000))
  return fields
}

function balanceRow(id: WeaponId | UpgradeId | ItemId | TankId | MapId | Mode | BotDifficulty, name: string, description: string, fields: Field[], values?: Values) {
  return { id, name, description, fields: fields.map(f => ({ ...f, current: values?.[f.key] ?? (f.inherit ? null : f.value) })), changed: !!values }
}

const weaponExplanations: Partial<Record<WeaponId, string>> = {
  slug: 'The standard shell. Every tank has unlimited Slugs.',
  heavy: 'A larger version of the standard shell with a wider blast by default.',
  shunt: 'Pushes nearby tanks away from the blast, which can send them over ledges or off an objective.',
  sunfall: 'A high-damage shell with a wide blast that can hit several tanks and carve a large crater.',
}

export function balanceRows(balance?: Balance) {
  return {
    weapons: WEAPON_IDS.map(id => {
      const { name, desc } = WEAPONS[id]
      const description = id === 'patch'
        ? `Restores up to ${weaponEffect(id, PATCH_POINTS, balance)} hull to every tank in range, including enemy tanks.`
        : weaponExplanations[id] ?? desc
      return balanceRow(id, name, description, weaponFields(id), balance?.weapons?.[id])
    }),
    upgrades: UPGRADE_IDS.map(id => {
      const { name, desc, step } = upgradeDef(id, balance)
      const description = desc.replaceAll('{n}', String(step))
        .replaceAll('{pct}', String(Math.round(step * 1000) / 10))
        .replaceAll('{fuel}', String(trackFuel(balance)))
      return balanceRow(id, name, description, upgradeFields(id), balance?.upgrades?.[id])
    }),
    gear: ITEM_IDS.map(id => balanceRow(id, ITEMS[id].name, gearDescription(id, balance), gearFields(id), balance?.gear?.[id])),
    tanks: BODIES.map((tank, index) => balanceRow(tank.id, tank.name, tankDescription(index, balance), tankFields(tank), balance?.tanks?.[tank.id])),
    maps: MAPS.map(id => balanceRow(id, MAP_NAMES[id], MAP_DESCRIPTIONS[id], mapFields, balance?.maps?.[id])),
    modes: MODES.map(id => balanceRow(id, MODE_NAMES[id], MODE_DESC[id], modeFields(id), balance?.modes?.[id])),
    bots: BOT_DIFFICULTIES.map(bot => balanceRow(bot.id, bot.name, bot.description, botFields(bot), balance?.bots?.[bot.id])),
  }
}

/** Validates one row and stores only values that differ from the game defaults. */
export function editBalance(balance: Balance | undefined, group: unknown, id: unknown, raw: unknown): Balance | string {
  const unknown = 'Unknown balance entry.'
  if (typeof id !== 'string') return unknown
  if (group === 'weapons' && Object.hasOwn(WEAPONS, id)) {
    const weapon = id as WeaponId
    const values = cleanValues(raw, weaponFields(weapon))
    if (typeof values === 'string') return values
    const weapons = { ...balance?.weapons }
    if (values) weapons[weapon] = values
    else delete weapons[weapon]
    return { ...balance, weapons }
  }
  if (group === 'upgrades' && Object.hasOwn(UPGRADES, id)) {
    const upgrade = id as UpgradeId
    const values = cleanValues(raw, upgradeFields(upgrade))
    if (typeof values === 'string') return values
    const upgrades = { ...balance?.upgrades }
    if (values) upgrades[upgrade] = values
    else delete upgrades[upgrade]
    return { ...balance, upgrades }
  }
  if (group === 'gear' && Object.hasOwn(ITEMS, id)) {
    const item = id as ItemId
    const values = cleanValues(raw, gearFields(item))
    if (typeof values === 'string') return values
    const gear = { ...balance?.gear }
    if (values) gear[item] = values
    else delete gear[item]
    return { ...balance, gear }
  }
  if (group === 'tanks') {
    const tank = BODIES.find(body => body.id === id)
    if (!tank) return unknown
    const values = cleanValues(raw, tankFields(tank))
    if (typeof values === 'string') return values
    const tanks = { ...balance?.tanks }
    if (values) tanks[tank.id] = values
    else delete tanks[tank.id]
    return { ...balance, tanks }
  }
  if (group === 'maps' && Object.hasOwn(MAP_NAMES, id)) {
    const map = id as MapId
    const values = cleanValues(raw, mapFields)
    if (typeof values === 'string') return values
    const maps = { ...balance?.maps }
    if (values) maps[map] = values
    else delete maps[map]
    return { ...balance, maps }
  }
  if (group === 'modes' && Object.hasOwn(MODE_NAMES, id)) {
    const mode = id as Mode
    const values = cleanValues(raw, modeFields(mode))
    if (typeof values === 'string') return values
    const modes = { ...balance?.modes }
    if (values) modes[mode] = values
    else delete modes[mode]
    return { ...balance, modes }
  }
  if (group === 'bots') {
    const bot = BOT_DIFFICULTIES.find(difficulty => difficulty.id === id)
    if (!bot) return unknown
    const values = cleanValues(raw, botFields(bot))
    if (typeof values === 'string') return values
    const bots = { ...balance?.bots }
    if (values) bots[bot.id] = values
    else delete bots[bot.id]
    return { ...balance, bots }
  }
  return unknown
}

function cleanValues(raw: unknown, fields: Field[]): Values | null | string {
  if (raw === null) return null
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'Enter values for this row.'
  const row = raw as Record<string, unknown>, values: Values = {}
  for (const f of fields) {
    const n = row[f.key]
    if (f.inherit && n === null) continue
    if (typeof n !== 'number' || !Number.isFinite(n) || n < f.min || n > f.max || Math.abs(n / f.step - Math.round(n / f.step)) > 1e-8) {
      return `${f.label} must be between ${f.min} and ${f.max} in increments of ${f.step}.`
    }
    if (f.inherit || n !== f.value) values[f.key] = n
  }
  return Object.keys(values).length ? values : null
}

export function weaponDef(id: WeaponId, balance?: Balance) {
  const def = WEAPONS[id], values = balance?.weapons?.[id]
  return values ? { ...def, ...values } : def
}

export function upgradeDef(id: UpgradeId, balance?: Balance) {
  const def = UPGRADES[id], values = balance?.upgrades?.[id]
  return values ? { ...def, step: values.step ?? def.step, prices: def.prices.map((n, i) => values[`price${i + 1}`] ?? n) } : def
}

export function tankDef(index: number, balance?: Balance) {
  const tank = BODIES[index] ?? BODIES[0], values = balance?.tanks?.[tank.id]
  return values ? { ...tank, ...values } : tank
}

export function mapDef(id?: MapId, balance?: Balance) {
  const values = id ? balance?.maps?.[id] : undefined
  return {
    gravity: values?.gravity ?? GRAVITY,
    windMax: values?.windMax ?? WIND_MAX,
    windGust: values?.windGust ?? WIND_GUST,
  }
}

export function modeSetup(id: Mode = 'classic', balance?: Balance) {
  const values = balance?.modes?.[id]
  return { rounds: values?.rounds, turnSecs: values?.turnSecs, cash: values?.cash }
}

export function modeRewards(id: Mode = 'classic', balance?: Balance) {
  const values = balance?.modes?.[id]
  return values ? { ...BASE_MODE_REWARDS, ...values } : BASE_MODE_REWARDS
}

const tankStyles: Record<TankId, string> = {
  wedge: 'A low-profile tank on tracks.',
  crawler: 'A wheeled tank with a broad armoured hull.',
  hover: 'A compact tank that rides on a cushion of air.',
  walker: 'A mechanical tank that walks on legs.',
  bulwark: 'A tracked tank with a tall armoured turret.',
  rover: 'A compact wheeled scout.',
  manta: 'A wide hover tank with a wing-shaped hull.',
  strider: 'A long-legged walking tank.',
}

export function tankDescription(index: number, balance?: Balance): string {
  const tank = tankDef(index, balance)
  const start = [`${tank.hp} hull`]
  if (tank.fuel) start.push(`${tank.fuel} fuel`)
  if (tank.shield) start.push(`${tank.shield} shield`)
  const falls = tank.chutes ? ` Gets ${tank.chutes} free fall save${tank.chutes === 1 ? '' : 's'} per round.` : ''
  const mend = tank.mend ? ` Restores ${tank.mend} hull at the start of each of its turns.` : ''
  return `${tankStyles[tank.id]} Starts each round with ${start.join(', ')}.${falls}${mend}`
}

export const trackFuel = (balance?: Balance): number => balance?.upgrades?.tracks?.fuel ?? TRACK_FUEL
export const weaponEffect = (id: WeaponId, fallback: number, balance?: Balance): number => balance?.weapons?.[id]?.effect ?? fallback

export function gearDef(id: ItemId, balance?: Balance) {
  const def = ITEMS[id], values = balance?.gear?.[id]
  return values ? { ...def, price: values.price ?? def.price, pack: values.pack ?? def.pack } : def
}

export function gearEffect<I extends ItemId>(id: I, key: keyof (typeof gearEffects)[I] & string, balance?: Balance): number {
  const fields: Record<string, Field> = gearEffects[id]
  return balance?.gear?.[id]?.[key] ?? fields[key].value
}

export function gearInRange(item: 'teleport' | 'decoy' | 'flare', tank: { x: number; z: number }, x: number, z: number, balance?: Balance): boolean {
  const range = gearEffect(item, 'range', balance)
  return range === 0 || Math.hypot(tank.x - x, tank.z - z) <= range
}

export const dischargerRadius = (balance?: Balance): number => gearEffect('discharger', 'radius', balance) || weaponDef('smoke', balance).blast

export function gearDescription(id: ItemId, balance?: Balance): string {
  switch (id) {
    case 'shield': return `Raises a shield at the start of the round that absorbs ${gearEffect(id, 'points', balance)} damage before your hull does.`
    case 'chute': return `Cancels one fall that would cost at least ${gearEffect(id, 'threshold', balance)} hull. The threshold applies to all parachutes, including any supplied by the tank body.`
    case 'fuel': return `Adds ${gearEffect(id, 'units', balance)} units of fuel for driving during your turns.`
    case 'repair': return `Restores up to ${gearEffect(id, 'points', balance)} hull at the start of your turn once you are missing at least ${gearEffect(id, 'threshold', balance)} hull.`
    case 'teleport': {
      const range = gearEffect(id, 'range', balance)
      return range ? `Jumps to dry, open ground within ${range} units. Your turn continues.` : ITEMS[id].desc
    }
    case 'calm': return `Reduces the current wind by ${gearEffect(id, 'percent', balance)}% for the rest of your turn.`
    case 'decoy': return `Places a dummy tank with ${gearEffect(id, 'points', balance)} hull within ${gearEffect(id, 'range', balance)} units to draw fire.`
    case 'mine': return `Buried under your tank. An enemy within ${gearEffect(id, 'trigger', balance)} units sets it off. It deals up to ${gearEffect(id, 'damage', balance)} damage within a blast radius of ${gearEffect(id, 'blast', balance)} units.`
    case 'flare': return `Calls a supply crate to open ground within ${gearEffect(id, 'range', balance)} units. Anyone can shoot it open.`
    case 'discharger': {
      const rounds = gearEffect(id, 'rounds', balance)
      return `Creates a smoke cloud with a ${dischargerRadius(balance)}-unit radius around your tank. The smoke lasts for ${rounds} pass${rounds === 1 ? '' : 'es'} through the turn order. Your turn continues.`
    }
    case 'cell': return `Raises a fresh ${gearEffect(id, 'points', balance)}-point shield if your current shield is weaker. Your turn continues.`
    case 'spotting': {
      const limit = gearEffect(id, 'limit', balance)
      return `Fires a harmless shell to show where it lands. You can fire up to ${limit} spotting round${limit === 1 ? '' : 's'} on your turn.`
    }
    case 'insurance': return `Pays $${gearEffect(id, 'payout', balance)} if another tank knocks you out this round. The policy expires at the end of the round.`
  }
}
