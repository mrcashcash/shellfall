import { mapThumb } from './mapThumb'
import { portrait } from '../scene/portrait'
import './lobby.css'
import { copyBox } from './dialog'
import { CASH_CHOICES, DEFAULT_RULES, MODES, MAPS, PALETTE, RULE_CHOICES, bankOn, rulesOf } from '../../shared/match'
import type { Mode, Rules } from '../../shared/match'
import type { MapId } from '../../shared/types'
import { WEAPON_IDS } from '../../shared/weapons'
import { account } from '../account'
import { css, h } from '../dom'
import { nm, t, td } from '../i18n'
import { LOOKS, lookName, lookProgress, lookRule, PAINTS, paintName, paintRule, progressText, readCounters, unlocked } from '../looks'
import type { Link } from '../net'
import { store } from '../store'

const RULE_KEYS = ['gravity', 'wind', 'crates', 'sudden', 'weather', 'buildings', 'friendly'] as const
const BODY_NUMS = [0, 1, 2, 3, 4, 5, 6, 7] as const
/** remembers whether the host has the extra rules open, across redraws */
let rulesOpen = false

/** What differs from a normal match, in words, or nothing. */
function rulesSummary(r: Rules): string {
  const parts: string[] = []
  for (const key of RULE_KEYS) {
    if (r[key] !== DEFAULT_RULES[key]) parts.push(key === 'buildings' ? t('rules.noBuildings') : t('rules.diff', { rule: t(`rule.${key}`), value: td(`rule.${key}.${r[key]}`) }).toLowerCase())
  }
  if (r.banned.length) parts.push(t('rules.banned', { list: r.banned.map(id => t(`weapon.${id}.name`)).join(', ') }))
  return parts.join('; ')
}

export function lobbyScreen(link: Link, leave: () => void): HTMLElement {
  const v = store.view!
  const rules = rulesOf(v.config), changed = rulesSummary(rules)
  const mode: Mode = v.config.mode ?? 'classic'
  const me = store.me()
  // a tournament duel is played as it was set up: there is nothing for its host to choose
  const cup = !!v.config.tournament
  const host = store.isHost() && !cup
  const full = v.players.length >= 8
  const url = `${location.origin}/r/${v.code}`
  const hostName = store.player(v.hostId)?.name

  const copy: HTMLButtonElement = h('button', {
    type: 'button', class: 'quiet',
    onclick: async () => {
      try { await navigator.clipboard.writeText(url); copy.textContent = t('lobby.copied') } catch { copyBox(t('lobby.copy.prompt'), url) }
    },
  }, t('lobby.copy'))

  const seats = h('ul', { class: 'seats' }, v.players.map(p => h('li', { class: p.id === store.you ? 'you' : '' },
    h('span', { class: 'dot', style: `background:${css(p.color)}` }),
    h('span', { class: 'who', dir: 'auto' }, p.name),
    v.config.teams && p.team !== undefined ? h('span', { class: `side side${p.team}` }, t(`team.${p.team}`)) : null,
    h('span', { class: 'meta' }, [p.id === v.hostId && t('lobby.meta.host'), p.bot ? t('lobby.meta.bot', { skill: t(`skill.${p.bot}`).toLowerCase() }) : '', p.id === store.you && t('lobby.meta.you')].filter(Boolean).join(', ') || td(`body.${p.body}.name`)),
    host && p.id !== store.you ? h('button', { type: 'button', class: 'tiny', 'aria-label': t('lobby.remove.label', { name: nm(p.name) }), onclick: () => link.act({ a: 'kick', target: p.id }) }, t('lobby.remove')) : null,
  )))

  const taken = new Set(v.players.filter(p => p.id !== store.you).map(p => p.color))
  const counters = readCounters(), paintOpen = unlocked(counters), nextPaint = paintOpen.indexOf(false)
  const mine = me && h('section', null,
    h('h3', null, t('lobby.tank')),
    h('div', { class: 'swatches', role: 'group', 'aria-label': t('lobby.colour') }, PALETTE.map(c => h('button', {
      type: 'button', class: 'swatch' + (me.color === c ? ' on' : ''), style: `background:${css(c)}`, disabled: taken.has(c),
      'aria-label': t('lobby.colour.label', { hex: css(c) }), 'aria-pressed': String(me.color === c), onclick: () => link.act({ a: 'setup', color: c }),
    }))),
    // each body is shown as it will look in the match: the player's own colour and paint on the real model
    h('div', { class: 'bodies tanks', role: 'group', 'aria-label': t('lobby.body') }, BODY_NUMS.map(i => {
      const src = portrait(i, me.color, me.paint ?? 0)
      return h('button', {
        type: 'button', class: me.body === i ? 'on' : '', 'aria-pressed': String(me.body === i), onclick: () => link.act({ a: 'setup', body: i }),
      }, src && h('img', { src, alt: '', width: 288, height: 192 }), h('span', null, t(`body.${i}.name`)))
    })),
    h('p', { class: 'note' }, td(`body.${me.body}.desc`)),
    h('div', { class: 'bodies paints', role: 'group', 'aria-label': t('lobby.paint') }, PAINTS.map((_, i) => {
      const on = (me.paint ?? 0) === i, locked = !paintOpen[i] && !on
      return h('button', {
        type: 'button', class: on ? 'on' : '', disabled: locked, 'aria-pressed': String(on), title: locked ? t('paint.locked.title', { progress: progressText(i, counters) }) : paintRule(i) || t('paint.always'),
        'aria-label': locked ? t('paint.locked.label', { name: paintName(i), progress: progressText(i, counters) }) : paintName(i), onclick: () => link.act({ a: 'setup', paint: i }),
      }, paintName(i))
    })),
    nextPaint >= 0 ? h('p', { class: 'note' }, t('paint.next', { name: paintName(nextPaint), progress: progressText(nextPaint, counters) })) : null,
    ...(['top', 'gear'] as const).map(kind => {
      const open = unlocked(counters, LOOKS[kind]), worn = me[kind] ?? 0
      return h('div', { class: 'bodies paints', role: 'group', 'aria-label': t(`lobby.${kind}`) }, LOOKS[kind].map((_, i) => {
        const on = worn === i, locked = !open[i] && !on, name = lookName(kind, i), progress = lookProgress(kind, i, counters)
        return h('button', {
          type: 'button', class: on ? 'on' : '', disabled: locked, 'aria-pressed': String(on), title: locked ? t('paint.locked.title', { progress }) : lookRule(kind, i) || t('paint.always'),
          'aria-label': locked ? t('paint.locked.label', { name, progress }) : name, onclick: () => link.act({ a: 'setup', [kind]: i }),
        }, name)
      }))
    }),
    v.config.teams && me.team !== undefined
      ? h('button', { type: 'button', class: 'quiet', onclick: () => link.act({ a: 'setup', team: me.team === 0 ? 1 : 0 }) }, t('lobby.team.switch', { mine: t(`team.${me.team}`), other: t(`team.${me.team === 0 ? 1 : 0}`) }))
      : null,
  )

  const pick = (label: string, value: number, options: [number, string][], set: (n: number) => void) =>
    h('label', { class: 'pick' }, label, h('select', { onchange: (e: Event) => set(Number((e.target as HTMLSelectElement).value)) },
      options.map(([n, text]) => h('option', { value: n, selected: n === value }, text))))

  const settings = host
    ? h('section', null,
        h('h3', null, t('lobby.match')),
        h('label', { class: 'pick' }, t('lobby.mode'), h('select', { onchange: (e: Event) => link.act({ a: 'config', config: { mode: (e.target as HTMLSelectElement).value as Mode } }) },
          MODES.map(id => h('option', { value: id, selected: id === mode }, t(`mode.${id}.name`))))),
        h('p', { class: 'note' }, t(`mode.${mode}.desc`)),
        h('div', { class: 'row' },
          pick(t('lobby.rounds'), v.config.rounds, [3, 4, 5, 6, 8, 10].map(n => [n, String(n)]), n => link.act({ a: 'config', config: { rounds: n } })),
          pick(t('lobby.turnTime'), v.config.turnSecs, [15, 25, 40, 60, 90].map(n => [n, t('unit.secs', { n })]), n => link.act({ a: 'config', config: { turnSecs: n } })),
        ),
        // the maps as small pictures to choose from; the list beside "Two teams" stays, for the keyboard and for screen readers
        !v.config.custom && h('div', { class: 'maps', role: 'group', 'aria-label': t('lobby.map') }, MAPS.map(id => {
          const src = mapThumb(id)
          return h('button', { type: 'button', class: id === v.config.map ? 'on' : '', 'aria-pressed': String(id === v.config.map), onclick: () => link.act({ a: 'config', config: { map: id } }) },
            src && h('img', { src, alt: '', width: 64, height: 64 }), h('span', null, t(`map.${id}`)))
        })),
        h('div', { class: 'row' },
          v.config.custom && h('p', { class: 'note' }, t('lobby.custom'), ' ', h('button', { type: 'button', class: 'quiet', onclick: () => link.act({ a: 'map', data: null }) }, t('lobby.custom.off'))),
          !v.config.custom && h('label', { class: 'pick' }, t('lobby.map'), h('select', { onchange: (e: Event) => link.act({ a: 'config', config: { map: (e.target as HTMLSelectElement).value as MapId } }) },
            MAPS.map(id => h('option', { value: id, selected: id === v.config.map }, t(`map.${id}`))))),
          h('label', { class: 'pick check' }, h('input', { type: 'checkbox', checked: v.config.teams, onchange: (e: Event) => link.act({ a: 'config', config: { teams: (e.target as HTMLInputElement).checked } }) }), t('lobby.teams')),
        ),
        h('div', { class: 'row' },
          h('label', { class: 'pick' }, t('lobby.size'), h('select', { onchange: (e: Event) => link.act({ a: 'config', config: { size: (e.target as HTMLSelectElement).value as 'full' | 'compact' } }) },
            (['full', 'compact'] as const).map(id => h('option', { value: id, selected: id === (v.config.size ?? 'full') }, t(`lobby.size.${id}`))))),
          pick(t('lobby.cash'), v.config.cash ?? 1500, CASH_CHOICES.map(n => [n, `$${n}`]), n => link.act({ a: 'config', config: { cash: n } })),
        ),
        bankOn({ ...v.config, bank: true }) && h('label', { class: 'pick check' }, h('input', { type: 'checkbox', checked: v.config.bank !== false, onchange: (e: Event) => link.act({ a: 'config', config: { bank: (e.target as HTMLInputElement).checked } }) }), t('lobby.bank')),
        h('label', { class: 'pick check' }, h('input', { type: 'checkbox', checked: !!v.config.open, onchange: (e: Event) => link.act({ a: 'config', config: { open: (e.target as HTMLInputElement).checked } }) }), t('lobby.open')),
        h('details', { class: 'rules', open: rulesOpen, ontoggle: (e: Event) => { rulesOpen = (e.target as HTMLDetailsElement).open } },
          h('summary', null, t('lobby.rules'), changed && h('span', { class: 'note' }, ` (${changed})`)),
          h('div', { class: 'row wrap' }, RULE_KEYS.map(key =>
            h('label', { class: 'pick' }, t(`rule.${key}`), h('select', { onchange: (e: Event) => link.act({ a: 'config', config: { rules: { ...rules, [key]: (e.target as HTMLSelectElement).value } as Rules } }) },
              RULE_CHOICES[key].map(id => h('option', { value: id, selected: id === rules[key] }, td(`rule.${key}.${id}`))))))),
          h('p', { class: 'note' }, t('lobby.shells')),
          h('div', { class: 'bans' }, WEAPON_IDS.filter(id => id !== 'slug').map(id =>
            h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !rules.banned.includes(id), onchange: (e: Event) => {
              const on = (e.target as HTMLInputElement).checked
              link.act({ a: 'config', config: { rules: { ...rules, banned: on ? rules.banned.filter(b => b !== id) : [...rules.banned, id] } } })
            } }), t(`weapon.${id}.name`)))),
        ),
        h('div', { class: 'bots' }, h('span', null, t('lobby.addBot')),
          ([1, 2, 3] as const).map(s => h('button', { type: 'button', class: 'quiet', disabled: full, onclick: () => link.act({ a: 'addBot', skill: s }) }, t(`skill.${s}`)))),
      )
    : h('p', { class: 'note' }, t('lobby.summary', {
        mode: t(`mode.${mode}.name`), rounds: v.config.rounds, secs: v.config.turnSecs,
        map: v.config.custom ? t('lobby.summary.ownMap') : t(`map.${v.config.map ?? 'hills'}`).toLowerCase(),
        size: v.config.size === 'compact' ? t('lobby.summary.compact') : '', teams: v.config.teams ? t('lobby.summary.teams') : '',
        cash: v.config.cash ?? 1500, house: changed ? t('lobby.summary.house', { rules: changed }) : '',
      }))

  const start = host
    ? [h('button', { type: 'button', class: 'primary big', disabled: (mode === 'range' ? v.players.length !== 1 : v.players.length < 2) || (v.config.teams && new Set(v.players.map(p => p.team)).size < 2), onclick: () => link.act({ a: 'start' }) }, t('lobby.start')),
       mode === 'range' ? v.players.length !== 1 && h('p', { class: 'note' }, t('lobby.range.one')) : v.players.length < 2 && h('p', { class: 'note' }, t('lobby.needTwo'))]
    : h('p', { class: 'note' }, cup ? t('cup.waiting') : me ? (hostName ? t('lobby.waiting', { host: nm(hostName) }) : t('lobby.waiting.host')) : t('lobby.full'))

  // a logged-in player is told what they will start with, and that bringing more than the room gives makes the match unrated
  const cash = v.config.cash ?? 1500
  // the room never says what anyone's account holds: this is the player's own figure, as their browser last heard it
  const held = account()?.bank
  const bank = me && held !== undefined && !cup
    ? h('p', { class: 'note bank-note' }, !bankOn(v.config) ? t('lobby.bank.off', { money: held.toLocaleString('en-US') })
      : t(held > cash ? 'lobby.bank.more' : 'lobby.bank.less', { money: held.toLocaleString('en-US'), start: Math.max(cash, held).toLocaleString('en-US') }))
    : null

  return h('aside', { class: 'panel lobby' },
    h('header', null, h('div', null, h('h2', null, t('lobby.room'), ' ', h('span', { class: 'code', dir: 'ltr' }, v.code)), h('p', { class: 'note' }, t('lobby.seats', { n: v.players.length }))), copy),
    seats, mine, settings, bank, start,
    h('button', { type: 'button', class: 'link', onclick: leave }, t('leave.room')),
  )
}
