// Finishers: the short gag a player arms beside Fire, played on an enemy wreck for everyone.
// Purely for show: nothing here touches damage, money, score, terrain or the dice.

/** Every finisher a shot can carry, by id. */
export const FINISHERS = ['hand', 'strike', 'piano'] as const
export type FinisherId = typeof FINISHERS[number]

/** True only for one of the ids above: anything else in a fire message is junk and means no finisher. */
export const isFinisher = (v: unknown): v is FinisherId => typeof v === 'string' && (FINISHERS as readonly string[]).includes(v)

/** The longest a finisher runs, in seconds: what it adds to its shot's clock. */
export const FINISH_SECS = 3
/** How long after the knock-out a finisher starts, in seconds. */
export const FINISH_LEAD = 0.4

/** A finisher a shot earned: which one, the wrecked tank it plays on, and when in the shot it starts. */
export interface Finish { kind: FinisherId; tank: string; t: number }
