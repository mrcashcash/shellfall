export const BOT_DIFFICULTIES = [
  { id: 'easy', skill: 1, name: 'Easy', description: 'By default, it uses one firing angle, starts with the widest aim spread, and spends mostly on shells and parachutes.' },
  { id: 'steady', skill: 2, name: 'Steady', description: 'By default, it tries several firing angles, buys protection and upgrades, and uses special shells when the situation calls for them.' },
  { id: 'sharp', skill: 3, name: 'Sharp', description: 'By default, it starts with the tightest aim, searches several firing angles, and can save up for an emergency teleport.' },
] as const

type Difficulty = (typeof BOT_DIFFICULTIES)[number]
export type BotDifficulty = Difficulty['id']
export type BotOverrides = Partial<Record<BotDifficulty, Record<string, number>>>

type Category = 'Aim' | 'Spending' | 'Weapons' | 'Gear use'
type Defaults = number | readonly [number, number, number]
const setting = (category: Category, label: string, defaults: Defaults, min: number, max: number, step = 1) =>
  ({ category, label, defaults, min, max, step })
const aimError = (label: string, defaults: Defaults) => setting('Aim', label, defaults, 0, 70, 0.1)
const wallet = (label: string, defaults: Defaults) => setting('Spending', label, defaults, -1, 100_000)
const toggle = (category: Category, label: string, defaults: Defaults) =>
  ({ ...setting(category, label, defaults, 0, 1), toggle: true as const })

const BOT_SETTINGS = {
  initialError: aimError('Starting aim spread (%)', [16, 6.5, 3.5]),
  minError: aimError('Minimum aim spread (%)', [4, 1, 0.4]),
  improvement: setting('Aim', 'Aim spread reduction after each shot (%)', 35, 0, 100),
  budget: setting('Spending', 'Maximum share of cash spent per shop visit (%)', 100, 0, 100),
  buyShells: toggle('Spending', 'Buy shells', 1),
  buyShields: toggle('Spending', 'Buy shields when out of stock', [0, 1, 1]),
  repairCash: wallet('Buy repair kits above this cash balance (−1 disables)', [-1, 1400, 1400]),
  upgradeCash: wallet('Buy upgrades above this cash balance (−1 disables)', [-1, 1800, 1800]),
  gearCash: wallet('Buy a rotating selection of gear above this cash balance (−1 disables)', [-1, 1500, 1500]),
  sunfallCash: wallet('Minimum cash before buying Sunfall (−1 disables)', 3200),
  shellChance: setting('Weapons', 'Chance to choose a purchased attack shell (%)', [30, 60, 60], 0, 100),
  shellHull: setting('Weapons', 'Choose attack shells only above this enemy hull plus shield', 30, 0, 2000),
  premiumChance: setting('Weapons', 'Chance to choose the most expensive attack shell when eligible (%)', [0, 50, 50], 0, 100),
  premiumHull: setting('Weapons', 'Choose the most expensive shell only above this enemy hull plus shield', 60, 0, 2000),
  piercerShield: setting('Weapons', 'Prefer Piercer at this enemy shield strength (−1 disables)', [-1, 20, 20], -1, 1000),
  smokeHull: setting('Weapons', 'Consider a Smoke shell below this hull', [0, 45, 45], 0, 1000),
  magnetHull: setting('Weapons', 'Consider a Magnet shell below this hull', [0, 75, 75], 0, 1000),
  mudHull: setting('Weapons', 'Consider protective mud walls below this hull', [0, 50, 50], 0, 1000),
  tactics: toggle('Weapons', 'Use tactical shells such as Patch Round and Slow Fuse', [0, 1, 1]),
  teleportHull: setting('Gear use', 'Teleport below this hull or near rising water (0 disables)', 35, 0, 1000),
  cellHull: setting('Gear use', 'Use a Shield Cell below this hull if the shield is empty', 60, 0, 1000),
  smokeGearHull: setting('Gear use', 'Use a Smoke Discharger below this hull', 50, 0, 1000),
  calmWind: setting('Gear use', 'Use Still Air above this wind strength (negative disables)', 5, -1, 32, 0.1),
  decoyHull: setting('Gear use', 'Place a decoy below this hull', 60, 0, 1000),
  flareDistance: setting('Gear use', 'Use a Supply Flare when no crate is within this distance (−1 disables)', 60, -1, 400),
  mineDistance: setting('Gear use', 'Lay a mine when an enemy is closer than this distance', 40, 0, 400),
}

type BotProfile = Record<keyof typeof BOT_SETTINGS, number>

export function botFields({ skill }: Difficulty) {
  return Object.entries(BOT_SETTINGS).map(([key, setting]) => {
    const { defaults, ...field } = setting
    return { key, ...field, value: typeof defaults === 'number' ? defaults : defaults[skill - 1] }
  })
}

const profiles = BOT_DIFFICULTIES.map(difficulty =>
  Object.fromEntries(botFields(difficulty).map(({ key, value }) => [key, value])) as BotProfile)

export function botProfile(skill: Difficulty['skill'], overrides?: BotOverrides): BotProfile {
  const profile = profiles[skill - 1]
  const custom = overrides?.[BOT_DIFFICULTIES[skill - 1].id]
  return custom ? { ...profile, ...custom } : profile
}
