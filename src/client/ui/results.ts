import { gainsOf } from '../../shared/level'
import type { MatchView } from '../../shared/match'
import type { ProfileRank } from '../../shared/rated'
import { PLACEMENT } from '../../shared/tiers'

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

/** What the results say of the player's rank after the match. The screen puts the rank's name into `args` where the line wants one. */
export interface RankLine {
  headline: { key: 'over.rank.gain' | 'over.rank.loss' | 'over.rank.same' | 'over.rank.placement' | 'over.rank.placed'; args: Record<string, string | number> }
  /** set when the match took them up or down a division or tier */
  moved: 'up' | 'down' | null
  /** why the match counted for less than usual, when it did */
  note: 'repeat' | 'left' | 'bots' | null
}

/** a change older than this belongs to an earlier match */
const FRESH = 10 * 60_000

/** Whether the match just finished counts toward rank, as far as the browser can tell: the server has the last word. */
export function ratedView(v: Pick<MatchView, 'players' | 'config' | 'banked'>): boolean {
  return !v.banked && v.players.length >= 2 && v.players.some(p => !p.bot) && v.config.mode !== 'range' && !v.config.daily && v.config.campaign == null
}

/**
 * The rank line for the results, from the newest change the server holds. Null when there is nothing to say: the match
 * was not rated, the server sent no standing, or the newest change is not from this match.
 */
export function rankLine(last: { at: number; delta: number; note: string; moved: string } | null | undefined, standing: ProfileRank | undefined, now: number, rated: boolean): RankLine | null {
  if (!rated || !last || !standing || Math.abs(now - last.at) > FRESH) return null
  const { rank } = standing
  const headline: RankLine['headline'] = !rank.placed ? { key: 'over.rank.placement', args: { n: PLACEMENT - rank.left, total: PLACEMENT } }
    // the fifth rated match is the one that ends placement
    : standing.rated === PLACEMENT ? { key: 'over.rank.placed', args: {} }
    : last.delta > 0 ? { key: 'over.rank.gain', args: { n: last.delta } }
    : last.delta < 0 ? { key: 'over.rank.loss', args: { n: '−' + Math.abs(last.delta) } }
    : { key: 'over.rank.same', args: {} }
  return {
    headline,
    moved: last.moved === 'up' || last.moved === 'down' ? last.moved : null,
    note: last.note === 'repeat' || last.note === 'left' || last.note === 'bots' ? last.note : null,
  }
}
