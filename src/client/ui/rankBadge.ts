import type { Rank } from '../../shared/tiers'
import { PALETTE } from '../../shared/match'
import { css, h } from '../dom'
import { t, td } from '../i18n'
import type { RankEntry } from '../ranks'
import './club.css'

type Shown = Pick<Rank, 'tier' | 'division' | 'placed'> & Partial<Pick<Rank, 'left'>>

/** the metal each tier's plate is struck in: face, edge */
const METAL: Record<string, [string, string]> = {
  recruit: ['#6f7782', '#3f454d'], gunner: ['#a8703c', '#5f3d1e'], sergeant: ['#74873f', '#3f4a20'], captain: ['#4f84ad', '#274763'],
  major: ['#c59a2e', '#6d5312'], colonel: ['#b0463d', '#5e201b'], general: ['#e6d8a0', '#8a7430'],
}
const PLATE = 'M4 3h32v23c0 9-8 14-16 17C12 40 4 35 4 26z'

/** A rank in words: "Captain II", or how far through placement the player is. */
export function rankName(r: Shown): string {
  if (!r.placed) return t('rank.unplaced')
  const tier = td(`rank.${r.tier}`)
  return r.division ? `${tier} ${td(`rank.division.${r.division}`)}` : tier
}

/** A club's tag in the club's colour, as it stands before a member's name. A colour off the palette falls back to the first. */
export function clubTag(tag: string, colour = 0): HTMLElement {
  return h('span', { class: 'club-tag', dir: 'ltr', style: `color:${css(PALETTE[colour] ?? PALETTE[0])}`, title: td('club.tag.title', { tag }) }, tag)
}

/** Fills the slot kept beside a name: the rank badge into it, and the club tag, when there is one, between it and the name. */
export function fillRankSlot(slot: HTMLElement, r: RankEntry): void {
  slot.append(rankBadge(r, 'small'))
  if (r.tag) slot.after(clubTag(r.tag, r.clubColour))
}

/**
 * A rank as a struck plate: the metal says the tier, the chevrons the division (three for the highest), and a star
 * marks the top tier. Someone still in placement gets a blank plate.
 */
export function rankBadge(r: Shown, size: 'small' | 'large' = 'small'): HTMLElement {
  const [face, edge] = r.placed ? METAL[r.tier] ?? METAL.recruit : ['none', 'currentColor']
  const marks = !r.placed
    ? '<circle cx="20" cy="22" r="2.4" fill="currentColor" opacity=".55"/>'
    : r.division === 0
      ? '<path d="M20 9l3.6 7.6 8.2 1-6 5.7 1.5 8.2L20 27.4l-7.3 4.1 1.5-8.2-6-5.7 8.2-1z" fill="#fff" fill-opacity=".92"/>'
      : Array.from({ length: 4 - r.division }, (_, i) => `<path d="M11 ${31 - i * 7.5}l9-6.5 9 6.5" fill="none" stroke="#fff" stroke-opacity=".92" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
  const el = h('span', { class: `rank-badge ${size}` + (r.placed ? '' : ' unplaced'), role: 'img', 'aria-label': rankName(r), title: rankName(r) })
  // fixed drawing, built from the tier table above: no text from players or the server goes into it
  el.innerHTML = `<svg viewBox="0 0 40 46" aria-hidden="true"><path d="${PLATE}" fill="${face}" stroke="${edge}" stroke-width="2.5" ${r.placed ? '' : 'stroke-dasharray="4 3" opacity=".6"'}/>${marks}</svg>`
  return el
}
