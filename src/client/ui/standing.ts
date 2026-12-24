import type { MissionView } from '../../shared/missions'
import type { ProfileRank } from '../../shared/rated'
import type { Shooting } from '../../shared/shooting'
import { sparkPath } from '../../shared/spark'
import { PLACEMENT } from '../../shared/tiers'
import { h } from '../dom'
import { has, t, td } from '../i18n'
import { rankBadge, rankName } from './rankBadge'

/** What the server says of a player's shooting: every shot ever, the figures drawn from them, and the grade of the recent ones. */
export interface ShootingView {
  total: Shooting
  figures: { hitRate: number; directRate: number; firstRate: number; longShare: number; windRate: number; dmgPerShot: number; shotsPerKill: number; toRange: number; favourite: string | null }
  grade: { score: number; letter: string; trust: number }
  recentShots: number
  needs: number
}

const pct = (share: number) => `${Math.round(share * 100)}%`

/** The player's rank: the plate, its name, how far the next step is, and how the points have moved lately. */
export function rankBlock(s: ProfileRank, position: number | null, peak: number): HTMLElement {
  const r = s.rank
  if (!r.placed) {
    return h('div', { class: 'rank-block' }, rankBadge(r, 'large'),
      h('div', { class: 'rank-main' },
        h('strong', { class: 'rank-name' }, t('rank.placement', { n: PLACEMENT - r.left, total: PLACEMENT })),
        h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(PLACEMENT), 'aria-valuenow': String(PLACEMENT - r.left) }, h('i', { style: `width:${((PLACEMENT - r.left) / PLACEMENT) * 100}%` })),
        h('small', null, t('rank.placement.why', { n: r.left }))))
  }
  const share = r.span ? Math.min(100, Math.round((r.into / r.span) * 100)) : 100
  const values = s.history.map(p => p.points)
  return h('div', { class: 'rank-block' }, rankBadge(r, 'large'),
    h('div', { class: 'rank-main' },
      h('div', { class: 'rank-line' }, h('strong', { class: 'rank-name' }, rankName(r)), h('span', { class: 'rank-points' }, t('rank.points', { n: r.points }))),
      h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(share) }, h('i', { style: `width:${share}%` })),
      h('small', null, [s.next ? t('rank.next', { n: s.next.points, name: rankName({ ...s.next, placed: true }) }) : t('rank.top'),
        position !== null && t('rank.position', { n: position }), peak > r.points && t('rank.best', { n: peak })].filter(Boolean).join('   ')),
      h('small', { class: s.sure ? 'sure' : 'settling' }, t(s.sure ? 'rank.sure' : 'rank.settling'))),
    values.length > 1 && spark(values))
}

/** the rank points after each of the last matches, as a small line */
function spark(values: number[]): HTMLElement {
  const el = h('span', { class: 'rank-spark', 'aria-hidden': 'true' })
  // a drawing made of numbers only
  el.innerHTML = `<svg viewBox="0 0 120 36" preserveAspectRatio="none"><path d="${sparkPath(values, 120, 36, 3)}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`
  return el
}

/** How the player shoots: the grade their recent matches earn, the lifetime figures, and each shell they have fired. */
/** The day's three missions: what each asks, how far along it is and what it pays. */
export function missionsBlock(v: MissionView): HTMLElement {
  return h('div', { class: 'missions' },
    h('ul', null, v.list.map(m => h('li', { class: m.done ? 'done' : '' },
      h('span', { class: 'ask' }, td(`mission.${m.metric}`)),
      h('span', { class: 'count' }, m.done ? td('mission.done') : td('mission.progress', { n: m.progress, goal: m.goal })),
      h('b', null, td('mission.xp', { n: m.xp })),
      h('div', { class: 'bar' }, h('i', { style: `width:${Math.round((m.progress / m.goal) * 100)}%` }))))),
    h('p', { class: 'small' + (v.allDone ? ' done' : '') }, td(v.allDone ? 'mission.bonus.done' : 'mission.bonus', { n: v.bonus })))
}

export function shootingBlock(v: ShootingView): HTMLElement {
  const s = v.total, f = v.figures
  if (!s.shots && !Object.keys(s.shells).length) return h('p', { class: 'note' }, t('shoot.none'))
  const graded = v.recentShots >= v.needs
  const fig = (label: string, value: string) => h('li', null, h('strong', null, value), h('span', null, label))
  const shells = Object.entries(s.shells).sort((a, b) => b[1].shots - a[1].shots).slice(0, 8)
  return h('div', { class: 'shooting' },
    h('div', { class: 'grade' + (graded ? ` g-${v.grade.letter}` : ' wait') },
      h('strong', { class: 'letter' }, graded ? v.grade.letter : '–'),
      h('div', null, h('span', null, t('shoot.grade')),
        h('small', null, graded ? t('shoot.grade.of', { n: v.grade.score, shots: v.recentShots }) : t('shoot.grade.wait', { n: v.needs - v.recentShots })))),
    h('ul', { class: 'figures' },
      fig(t('shoot.hitRate'), pct(f.hitRate)), fig(t('shoot.direct'), pct(f.directRate)), fig(t('shoot.first'), pct(f.firstRate)), fig(t('shoot.wind'), pct(f.windRate)),
      fig(t('shoot.dmgShot'), String(Math.round(f.dmgPerShot))), fig(t('shoot.best'), String(s.best)), fig(t('shoot.longest'), String(s.longest)), fig(t('shoot.toRange'), f.toRange ? f.toRange.toFixed(1) : '–'),
      fig(t('shoot.kills'), String(s.kills)), fig(t('shoot.own'), String(s.own))),
    shells.length > 0 && h('table', { class: 'shells' },
      h('thead', null, h('tr', null, h('th', null, t('shoot.shell')), h('th', { class: 'num' }, t('shoot.shots')), h('th', { class: 'num' }, t('shoot.hitRate')), h('th', { class: 'num' }, t('shoot.dmg')))),
      h('tbody', null, shells.map(([id, k]) => h('tr', null,
        h('td', null, has(`weapon.${id}.name`) ? td(`weapon.${id}.name`) : id), h('td', { class: 'num' }, String(k.shots)),
        h('td', { class: 'num' }, k.shots ? pct(k.hits / k.shots) : '–'), h('td', { class: 'num' }, String(k.dmg)))))))
}
