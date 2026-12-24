import { TIERS, type Rank } from '../shared/tiers'

/** what a bot of each level is taken to be worth, in rank points, when a room is weighed up */
const BOT_POINTS: Record<number, number> = { 1: 440, 2: 880, 3: 1080 }
/** someone with no rank yet, or still in placement */
const UNRANKED_POINTS = 300
/** the server answers for this many players at once: a full room */
const MAX_IDS = 8
/** how long after a failed ask the same players may be asked for again */
const RETRY_MS = 30_000
/** the only ids the server knows: anything else (a bot, say) is never sent */
const PLAYER_ID = /^[0-9a-f]{16}$/

/** How strong one seat is taken to be when judging a room: a bot by its level, a person by their rank once they have one. */
export function seatPoints(p: { bot: number }, rank: Rank | undefined): number {
  if (p.bot) return BOT_POINTS[p.bot] ?? UNRANKED_POINTS
  return rank && rank.placed && Number.isFinite(rank.points) ? rank.points : UNRANKED_POINTS
}

/**
 * The numbers a room's fairness is judged on: every seat on its own, or in a team match the average of each side.
 * A side with nobody on it counts as nothing, so a room that cannot start does not read as even.
 */
export function fairPoints(seats: readonly { id: string; bot: number; team?: number }[], ranks: Record<string, Rank>, teams: boolean): number[] {
  if (!teams) return seats.map(p => seatPoints(p, ranks[p.id]))
  return [0, 1].map(side => {
    const on = seats.filter(p => p.team === side)
    return on.length ? on.reduce((sum, p) => sum + seatPoints(p, ranks[p.id]), 0) / on.length : 0
  })
}

/** What is kept for one player: their rank, and the tag and colour of their club when they are in one. */
export type RankEntry = Rank & { tag?: string; clubColour?: number }

const known = new Map<string, RankEntry>()
/** every id asked about this visit: being fetched now, answered, or the time its ask failed */
const asked = new Map<string, 'asking' | 'done' | number>()
/** screens to tell when an answer comes in */
const waiting = new Set<() => void>()

/** Only a rank shaped as the server makes them is kept: these values end up in class names and word keys. */
function clean(raw: unknown): Rank | null {
  const r = raw as Partial<Rank> | null
  if (!r || typeof r !== 'object') return null
  if (!TIERS.some(tier => tier.id === r.tier) || ![0, 1, 2, 3].includes(r.division as number) || typeof r.placed !== 'boolean') return null
  const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0)
  return { tier: r.tier!, division: r.division!, placed: r.placed, points: num(r.points), left: num(r.left), into: num(r.into), span: num(r.span) }
}

/** The club part of an answer: the tag is shown beside names and the colour picks from the palette, so only well shaped ones pass. */
export function cleanClub(raw: unknown): { tag?: string; clubColour?: number } {
  const r = raw as { tag?: unknown; clubColour?: unknown } | null
  if (!r || typeof r !== 'object' || typeof r.tag !== 'string' || !/^[A-Z0-9]{2,4}$/.test(r.tag)) return {}
  const c = r.clubColour
  return { tag: r.tag, ...(typeof c === 'number' && Number.isInteger(c) && c >= 0 && c <= 7 ? { clubColour: c } : {}) }
}

/**
 * The ranks already known for these players. Any of them not asked about yet this visit is fetched, once, and `onChange`
 * is called when the answer brings something new. A player the server does not know simply never gets a rank.
 */
/** After a match the ranks may have moved: the next look asks again, and what is shown stays until the answer comes. */
export function ranksMoved(): void {
  for (const [id, state] of asked) if (state === 'done') asked.delete(id)
}

export function ranksFor(ids: string[], onChange: () => void): Record<string, RankEntry> {
  const now = Date.now()
  const need = [...new Set(ids)].filter(id => {
    if (!PLAYER_ID.test(id)) return false
    const state = asked.get(id)
    return state === undefined || (typeof state === 'number' && now - state >= RETRY_MS)
  }).slice(0, MAX_IDS)
  // a screen drawn while an ask is in the air wants to hear of the answer too
  if (need.length || ids.some(id => asked.get(id) === 'asking')) waiting.add(onChange)
  if (need.length) {
    for (const id of need) asked.set(id, 'asking')
    void fetch(`/api/ranks?ids=${need.join(',')}`)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error('refused'))))
      .then((body: { ranks?: Record<string, unknown> }) => {
        let fresh = false
        for (const id of need) {
          asked.set(id, 'done')
          const rank = body && body.ranks && Object.hasOwn(body.ranks, id) ? clean(body.ranks[id]) : null
          if (rank) { known.set(id, { ...rank, ...cleanClub(body.ranks![id]) }); fresh = true }
        }
        return fresh
      })
      // quiet: a room is perfectly usable without the badges
      .catch(() => { for (const id of need) asked.set(id, Date.now()); return false })
      .then(fresh => {
        const tell = fresh ? [...waiting] : []
        // once nothing is in the air nobody is left waiting, so screens long gone are not held on to
        if (fresh || ![...asked.values()].includes('asking')) waiting.clear()
        for (const fn of tell) fn()
      })
  }
  const out: Record<string, RankEntry> = {}
  for (const id of ids) { const rank = known.get(id); if (rank) out[id] = rank }
  return out
}
