import { tankDescription, type Balance } from '../../shared/balance'
import { PALETTE } from '../../shared/match'
import type { Player } from '../../shared/types'
import { css, h } from '../dom'
import { t, td } from '../i18n'
import { LOOKS, lookName, lookProgress, lookRule, PAINTS, paintName, paintRule, progressText, readCounters, unlocked } from '../looks'
import type { Link } from '../net'
import { portrait } from '../scene/portrait'

const BODY_NUMS = [0, 1, 2, 3, 4, 5, 6, 7] as const

/** one labelled group of choices */
export const group = (label: string, cls: string, kids: unknown, note?: string | null): HTMLElement =>
  h('div', { class: 'field' }, h('span', { class: 'label' }, label), h('div', { class: cls, role: 'group', 'aria-label': label }, kids as HTMLElement[]), note ? h('p', { class: 'note' }, note) : null)

/**
 * A player's own tank: its colour, its body, and the looks they have earned. Shown in the room before a match, and again
 * in the supply stop before the first round, which is the last moment any of it can be changed.
 */
export function tankPicker(link: Link, me: Player, players: readonly Player[], balance?: Balance): HTMLElement[] {
  const taken = new Set(players.filter(p => p.id !== me.id).map(p => p.color))
  const counters = readCounters(), paintOpen = unlocked(counters), nextPaint = paintOpen.indexOf(false)
  return [
    group(t('lobby.look.colour'), 'swatches', PALETTE.map(c => h('button', {
      type: 'button', class: 'swatch' + (me.color === c ? ' on' : ''), style: `background:${css(c)}`, disabled: taken.has(c),
      'aria-label': t('lobby.colour.label', { hex: css(c) }), 'aria-pressed': String(me.color === c), onclick: () => link.act({ a: 'setup', color: c }),
    }))),
    // each body is shown as it will look in the match: the player's own colour and paint on the real model
    group(t('lobby.look.body'), 'tanks', BODY_NUMS.map(i => {
      const src = portrait(i, me.color, me.paint ?? 0)
      return h('button', {
        type: 'button', class: me.body === i ? 'on' : '', 'aria-pressed': String(me.body === i), onclick: () => link.act({ a: 'setup', body: i }),
      }, src && h('img', { src, alt: '', width: 288, height: 192 }), h('span', null, t(`body.${i}.name`)))
    })),
    h('p', { class: 'perk' }, h('strong', null, td(`body.${me.body}.name`)), ' ', balance?.tanks ? tankDescription(me.body, balance) : td(`body.${me.body}.desc`)),
    group(t('lobby.look.paint'), 'chips', PAINTS.map((_, i) => {
      const on = (me.paint ?? 0) === i, locked = !paintOpen[i] && !on
      return h('button', {
        type: 'button', class: (on ? 'on' : '') + (locked ? ' locked' : ''), disabled: locked, 'aria-pressed': String(on), title: locked ? t('paint.locked.title', { progress: progressText(i, counters) }) : paintRule(i) || t('paint.always'),
        'aria-label': locked ? t('paint.locked.label', { name: paintName(i), progress: progressText(i, counters) }) : paintName(i), onclick: () => link.act({ a: 'setup', paint: i }),
      }, paintName(i))
    }), nextPaint >= 0 ? t('paint.next', { name: paintName(nextPaint), progress: progressText(nextPaint, counters) }) : null),
    ...(['top', 'gear'] as const).map(kind => {
      const open = unlocked(counters, LOOKS[kind]), worn = me[kind] ?? 0, next = open.indexOf(false)
      return group(t(`lobby.look.${kind}`), 'chips', LOOKS[kind].map((_, i) => {
        const on = worn === i, locked = !open[i] && !on, name = lookName(kind, i), progress = lookProgress(kind, i, counters)
        return h('button', {
          type: 'button', class: (on ? 'on' : '') + (locked ? ' locked' : ''), disabled: locked, 'aria-pressed': String(on), title: locked ? t('paint.locked.title', { progress }) : lookRule(kind, i) || t('paint.always'),
          'aria-label': locked ? t('paint.locked.label', { name, progress }) : name, onclick: () => link.act({ a: 'setup', [kind]: i }),
        }, name)
      }), next >= 0 ? lookProgress(kind, next, counters) : null)
    }),
  ]
}
