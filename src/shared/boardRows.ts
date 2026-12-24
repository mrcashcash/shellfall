import { dayOf, weekKey } from './daily'

export type BoardTab = 'all' | 'week' | 'season' | 'marksman' | 'daily' | 'twist'

/** The tabs of the record books, in the order they are shown. */
export const BOARD_TABS: readonly BoardTab[] = ['all', 'week', 'season', 'marksman', 'daily', 'twist']

export interface BoardColumn { key: string; label: string; num: boolean }

/** Where a tab's rows come from. The challenges are named by the day or week `now` falls in. */
export function boardUrl(tab: BoardTab, now: number): string {
  if (tab === 'twist') return `/api/daily/${weekKey(now)}`
  if (tab === 'daily') return `/api/daily/${dayOf(now)}`
  return tab === 'all' ? '/api/leaderboard' : `/api/leaderboard?span=${tab}`
}

/** The columns after place and player. `label` is a language key, not words. */
export function boardColumns(tab: BoardTab): BoardColumn[] {
  const col = (key: string): BoardColumn => ({ key, label: `tables.${key}`, num: true })
  if (tab === 'daily' || tab === 'twist') return [col('score')]
  if (tab === 'marksman') return [col('grade'), col('hitRate'), col('shots')]
  return [col('points'), col('won'), col('played')]
}

const LETTERS = ['S', 'A', 'B', 'C', 'D']

/** One cell as text. Rows come off the network, so anything missing or odd reads as nought and never throws. */
export function boardCell(row: Record<string, unknown>, key: string): string {
  const v = row[key]
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 0
  if (key === 'hitRate') return `${Math.round(n * 100)}%`
  // only the five known letters are shown, whatever the server sends
  if (key === 'grade' && typeof row.letter === 'string' && LETTERS.includes(row.letter)) return `${row.letter} ${Math.round(n)}`
  return String(Math.round(n))
}
