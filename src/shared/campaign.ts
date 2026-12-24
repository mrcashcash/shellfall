import type { Action, Config, Match, Rules } from './match'
import type { Player } from './types'

/** One set match against bots. */
export interface Level {
  name: string
  blurb: string
  bots: (1 | 2 | 3)[]
  config: Partial<Config>
  rules?: Partial<Rules>
}

const calm: Partial<Rules> = { weather: 'clear', buildings: 'off' }

/** Ten matches that get harder, each with its own ground and twist. */
export const LEVELS: Level[] = [
  { name: 'First shots', blurb: 'One easy bot, no wind, plenty of time.', bots: [1], config: { map: 'plains', rounds: 3, turnSecs: 90 }, rules: { ...calm, wind: 'none' } },
  { name: 'Over the hill', blurb: 'An easy bot behind rolling hills. Now the wind blows.', bots: [1], config: { map: 'hills', rounds: 3, turnSecs: 60 }, rules: calm },
  { name: 'Two against one', blurb: 'Two easy bots. Pick your fights.', bots: [1, 1], config: { map: 'hills', rounds: 3, turnSecs: 60 }, rules: { weather: 'clear' } },
  { name: 'Island hopping', blurb: 'A steady bot across the water. Short shots drown.', bots: [2], config: { map: 'islands', rounds: 3, turnSecs: 60 }, rules: { weather: 'clear' } },
  { name: 'Hold the hill', blurb: 'King of the hill against two steady bots.', bots: [2, 2], config: { map: 'hills', mode: 'hill', rounds: 3, turnSecs: 60 } },
  { name: 'Rain in the canyon', blurb: 'Steep walls, wet slopes, two steady bots.', bots: [2, 2], config: { map: 'canyon', rounds: 4, turnSecs: 45 }, rules: { weather: 'rain' } },
  { name: 'Bare knuckle', blurb: 'No shop. Three bots with the same kit as you.', bots: [1, 2, 2], config: { map: 'plains', mode: 'bare', size: 'compact', rounds: 4, turnSecs: 45 } },
  { name: 'Thin air', blurb: 'Low gravity on the high peaks. Everything flies too far.', bots: [2, 3], config: { map: 'peaks', rounds: 4, turnSecs: 45 }, rules: { gravity: 'low' } },
  { name: 'Storm front', blurb: 'Lightning, wild wind, and three bots who do not mind either.', bots: [2, 2, 3], config: { map: 'hills', rounds: 4, turnSecs: 40 }, rules: { weather: 'storm', wind: 'wild' } },
  { name: 'The last ridge', blurb: 'Three sharp bots, an early rising sea, and nowhere to hide.', bots: [3, 3, 3], config: { map: 'peaks', rounds: 5, turnSecs: 40 }, rules: { sudden: 'early' } },
]

/** What the host sends, in order, to set a fresh one-player lobby up as a level and start it. */
export function levelActions(index: number): Action[] {
  const level = LEVELS[index]
  if (!level) return []
  return [
    { a: 'config', config: { teams: false, size: 'full', mode: 'classic', cash: 1500, open: false, ...level.config, campaign: index, rules: { gravity: 'normal', wind: 'normal', crates: 'normal', sudden: 'normal', banned: [], weather: 'mixed', buildings: 'on', friendly: 'on', ...level.rules } } },
    ...level.bots.map(skill => ({ a: 'addBot', skill }) as Action),
    { a: 'start' },
  ]
}

/** Stars for a finished level: one for winning, one for winning by a street, one for good shooting. */
export function stars(m: Pick<Match, 'players'>, you: string): 0 | 1 | 2 | 3 {
  const ranked = [...m.players].sort((a, b) => b.score - a.score), me: Player | undefined = m.players.find(p => p.id === you)
  if (!me || ranked[0].id !== you) return 0
  const margin = me.score - (ranked[1]?.score ?? 0), st = me.stats
  const sharp = !!st && st.shots > 0 && st.hits / st.shots >= 0.4
  return (1 + (margin >= 200 ? 1 : 0) + (sharp ? 1 : 0)) as 1 | 2 | 3
}
