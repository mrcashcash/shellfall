import { gainsOf } from '../../shared/level'
import type { MatchView } from '../../shared/match'

/** How the match went for the one looking at the results. Someone who only watched has no stake in it. */
export type Mood = 'won' | 'lost' | 'draw' | 'watched'

export interface Headline {
  /** which line to show: a winner by name, a winning side, a tie at the top, or sides that finish level */
  key: 'over.win' | 'over.team.win' | 'over.tie' | 'over.level'
  /** what the line needs filled in; `team` is the side's number, for the screen to put into words */
  args: { name?: string; team?: number }
  mood: Mood
}

const rank = <P extends { score: number; kills: number }>(list: readonly P[]): P[] => [...list].sort((a, b) => b.score - a.score || b.kills - a.kills)

/** The line at the head of the results, and what it means for `you`. It ranks as the table under it does. */
export function headline(v: Pick<MatchView, 'players' | 'config'>, you: string): Headline {
  const me = v.players.find(p => p.id === you)
  if (v.config.teams) {
    const sides = [0, 1].map(t => ({ t, score: v.players.filter(p => p.team === t).reduce((s, p) => s + p.score, 0) })).sort((a, b) => b.score - a.score)
    if (sides[0].score === sides[1].score) return { key: 'over.level', args: {}, mood: me ? 'draw' : 'watched' }
    return { key: 'over.team.win', args: { team: sides[0].t }, mood: !me ? 'watched' : me.team === sides[0].t ? 'won' : 'lost' }
  }
  const ranked = rank(v.players), top = ranked[0]
  if (ranked.length > 1 && ranked[1].score === top.score) return { key: 'over.tie', args: {}, mood: !me ? 'watched' : me.score === top.score ? 'draw' : 'lost' }
  return { key: 'over.win', args: { name: top.name }, mood: !me ? 'watched' : top.id === you ? 'won' : 'lost' }
}

/** the most tanks the banner has room for */
export const BANNER_ROOM = 4

/** Whose tanks stand on the banner, best first: the winner, those level at the top, or the winning side. Nobody when the sides finish level. */
export function winnersOf(v: Pick<MatchView, 'players' | 'config'>): string[] {
  const ranked = rank(v.players)
  if (!ranked.length) return []
  const h = headline(v, '')
  const who = h.key === 'over.level' ? [] : h.key === 'over.team.win' ? ranked.filter(p => p.team === h.args.team) : ranked.filter(p => p.score === ranked[0].score)
  return who.slice(0, BANNER_ROOM).map(p => p.id)
}

/** The experience this match is worth to `you`, worked out as the server does it. For show only: the server gives it. */
export function xpOfMatch(v: Pick<MatchView, 'players' | 'config'>, you: string): number {
  const players = v.players.map(p => ({ id: p.id, name: p.name, score: p.score, kills: p.kills ?? 0, bot: p.bot ?? 0, finished: !!p.bot || p.connected !== false, place: 1 + v.players.filter(q => q.score > p.score).length }))
  return gainsOf({ mode: v.config.mode ?? 'classic', players }).find(g => g.id === you)?.xp ?? 0
}

/** The medals the match just finished added to this player's tally, for the results to show large. Set as the match ends. */
export const justWon: { ids: string[] } = { ids: [] }
