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
/** how far one press of a drive key or button takes a tank */
export const DRIVE_STEP = 2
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
/** a Supply Flare has to be thrown this close to the tank that throws it, and no nearer than `FLARE_CLEAR` to a crate already lying there */
export const FLARE_RANGE = 40
export const FLARE_CLEAR = 4

/** the turn length for a player who has let the clock run out twice running */
/** how hard a magnet pulls a shell right beside it, and how many times round the table fields last */
export const MAGNET_PULL = 70
export const MAGNET_ROUNDS = 3
export const SMOKE_ROUNDS = 2
/** how many times round the table a Mire's bog holds whoever stands in it */
export const BOG_ROUNDS = 2
export const MOLE_REACH = 20
export const MOLE_SPEED = 16
/** lightning in a storm: how often (in turns), how hard, how wide */
export const BOLT_EVERY = 4
export const BOLT_DAMAGE = 30
export const BOLT_RADIUS = 8
/** how much of the usual slope a tank can still climb in the wet */
export const WET_GRIP = 0.6
export const FOG_SIGHT = 60
/** king of the hill: what a turn begun on the hill pays, and the fuel everyone gets to reach it */
export const HILL_POINTS = 60
export const HILL_FUEL = 24
export const HILL_RADIUS = 14
/** the target range: how many targets, how many shots, and what they pay */
export const RANGE_TARGETS = 5
export const RANGE_SHOTS = 10
export const RANGE_TARGET_POINTS = 100
export const RANGE_SHOT_BONUS = 20
/** capture the crate: what bringing the prize home pays, and how close counts */
export const CAPTURE_POINTS = 250
export const CAPTURE_REACH = 9
export const PRIZE_REACH = 4.5
export const IDLE_TURN_SECS = 10
/** how long a lobby seat is kept for someone who dropped out, e.g. to reload the page */
export const SEAT_HOLD_MS = 120000
