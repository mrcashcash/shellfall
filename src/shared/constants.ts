export const WORLD = 256
export const GRID = 129
export const CELL = 2
export const HALF = WORLD / 2

export const GRAVITY = 30
export const SIM_DT = 1 / 60
/** muzzle speed at power 100 */
export const MAX_SPEED = 90
export const MAX_SIM_TIME = 20
/** strongest wind, as a horizontal acceleration */
export const WIND_MAX = 8

export const TANK_HP = 100
export const TANK_RADIUS = 2.5
/** a drop this small costs nothing */
export const FALL_FREE = 3
export const FALL_DMG_PER_UNIT = 3
export const FUEL_PER_UNIT = 1
export const MAX_SLOPE_DRIVE = 1.2

export const START_MONEY = 1500
export const MONEY_PER_DMG = 4
export const KILL_BONUS = 600
export const SURVIVE_BONUS = 400
export const SELF_DMG_PENALTY = 4

export const ELEV_MIN = 5
export const ELEV_MAX = 89
export const POWER_MIN = 5
export const POWER_MAX = 100

export const MIN_HEIGHT = 1
export const MAX_HEIGHT = 90
export const SPAWN_RING = 85
export const MAX_PLAYERS = 8

/** falls that would cost less than this are not worth a parachute */
export const CHUTE_MIN_DMG = 10
/** tanks start between these distances from the centre */
export const SPAWN_MIN = 62
export const SPAWN_MAX = 100

/** paid to every player when a round ends */
export const ROUND_STIPEND = 300
/** extra for each place a player is behind the leader (up to four places), so an early death does not snowball */
export const CATCH_UP = 150

/** height of the sea; ground below it is under water */
export const WATER_LEVEL = 2.6
/** supply crates: dropped when a round starts, a few more as it goes on, and won by landing a shell on one */
export const CRATES_PER_ROUND = 2
export const CRATE_MAX = 3
/** chance that a new crate comes down as a turn begins */
export const CRATE_CHANCE = 0.18
/** how far beyond the blast a crate can be and still be caught */
export const CRATE_REACH = 2.5
export const CRATE_CASH = 400
export const CRATE_SCORE = 25

/** once every tank has had this many turns in a round, the sea starts to rise */
export const SUDDEN_DEATH_CYCLES = 6
/** how far the sea climbs each turn after that */
export const SEA_RISE = 1.2
/** what a tank under water loses each turn */
export const DROWN_DAMAGE = 34
/** how far the wind may swing between turns (radians) and change in strength */
export const WIND_SWING = 0.45
export const WIND_GUST = 1.6
export const MINE_TRIGGER = 3.5
export const MINE_BLAST = 9
export const MINE_DAMAGE = 45
export const DECOY_HP = 40
/** a decoy has to be set up this close to its owner */
export const DECOY_RANGE = 40

/** the turn length for a player who has let the clock run out twice running */
export const IDLE_TURN_SECS = 10
/** how long a lobby seat is kept for someone who dropped out, e.g. to reload the page */
export const SEAT_HOLD_MS = 120000
