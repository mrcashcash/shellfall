import { mapThumb } from './mapThumb'
import { art } from './art'
import { keepTab, lobbyTabs, type LobbyTab } from './lobbyTabs'
import { clock, firstRing, openStage, sidesOf } from './openGame'
import { PANELS, type Panel } from './waitBar'
import { portrait } from '../scene/portrait'
import './lobby.css'
import { copyBox } from './dialog'
import { clubTag, fillRankSlot } from './rankBadge'
import { balanceTeams, fairness } from '../../shared/fair'
import { CASH_CHOICES, DEFAULT_RULES, MODES, MAPS, PALETTE, RULE_CHOICES, bankOn, rulesOf } from '../../shared/match'
import type { Mode, Rules } from '../../shared/match'
import { queueOf, type Queue } from '../../shared/queue'
import type { MapId } from '../../shared/types'
import { WEAPON_IDS } from '../../shared/weapons'
import { account } from '../account'
import { audio } from '../audio'
import { warWait } from '../clubs'
import { css, h } from '../dom'
import { nm, t, td } from '../i18n'
import { LOOKS, lookName, lookProgress, lookRule, PAINTS, paintName, paintRule, progressText, readCounters, unlocked } from '../looks'
import type { Link } from '../net'
import { fairPoints, ranksFor, seatPoints } from '../ranks'
import { store } from '../store'

const RULE_KEYS = ['gravity', 'wind', 'crates', 'sudden', 'weather', 'buildings', 'friendly'] as const
const BODY_NUMS = [0, 1, 2, 3, 4, 5, 6, 7] as const
/** the page of the room screen in use, and how far down it is scrolled: both are kept across the redraw every change brings */
let tabNow: LobbyTab = 'players', scrolled = 0

/** the open game this player last had a seat in: it outlives the redraw every change brings */
let seatedIn = ''

/** Runs `draw` now and every second after, until the element it keeps fresh has left the page. */
function everySecond(el: HTMLElement, draw: () => void): HTMLElement {
  draw()
  const timer = window.setInterval(() => { if (el.isConnected) draw(); else clearInterval(timer) }, 1000)
  return el
}

/** The foot of an open game, which nobody hosts: who is still needed, the countdown, or the roll-call before it begins. */
function openFoot(link: Link, q: Queue): HTMLElement {
  const v = store.view!
  // the server's times, read on this device's clock
  const left = (at: number) => at - (Date.now() + store.skew)
  const stage = openStage(v, store.you)
  if (stage === 'short') {
    const need = h('p', { class: 'note waiting' }, td('open.need', { n: v.players.filter(p => !p.bot && p.connected).length, min: q.min }))
    const fillAt = v.fillAt
    if (fillAt === undefined) return need
    // nobody else has come: after a wait, anyone seated may begin against bots. The button counts down to the moment the server will take it
    const fill: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => link.act({ a: 'fill' }) })
    everySecond(fill, () => {
      const ms = left(fillAt)
      fill.disabled = ms > 0
      fill.textContent = ms > 0 ? td('open.fill.in', { time: clock(ms) }) : td('open.fill')
    })
    return h('div', { class: 'open-wait' }, need, h('div', { class: 'fill' }, h('span', { class: 'note' }, td('open.fill.ask')), fill))
  }
  if (stage === 'count') {
    const line = h('p', { class: 'note waiting', role: 'timer' })
    return everySecond(line, () => { line.textContent = td('open.starts', { time: clock(left(v.startsAt!)) }) })
  }
  const check = v.check!
  if (stage === 'answered') return h('p', { class: 'note waiting' }, td('open.answered', { n: check.here.length, total: v.players.length }))
  // asked whether they are still there: a player in another tab should notice, so the title says so and a chime rings once
  document.title = td('title.starting')
  if (firstRing(check.until)) audio.ready()
  const btn: HTMLButtonElement = h('button', { type: 'button', class: 'primary big', onclick: () => link.act({ a: 'here' }) })
  return everySecond(btn, () => { btn.textContent = td('open.here', { secs: Math.max(0, Math.ceil(left(check.until) / 1000)) }) })
}

/** What differs from a normal match, in words, or nothing. */
function rulesSummary(r: Rules): string {
  const parts: string[] = []
  for (const key of RULE_KEYS) {
    if (r[key] !== DEFAULT_RULES[key]) parts.push(key === 'buildings' ? t('rules.noBuildings') : t('rules.diff', { rule: t(`rule.${key}`), value: td(`rule.${key}.${r[key]}`) }).toLowerCase())
  }
  if (r.banned.length) parts.push(t('rules.banned', { list: r.banned.map(id => t(`weapon.${id}.name`)).join(', ') }))
  return parts.join('; ')
}

export function lobbyScreen(link: Link, leave: () => void, elsewhere?: (what: Panel) => void, sit?: () => void): HTMLElement {
  const v = store.view!
  const rules = rulesOf(v.config), changed = rulesSummary(rules)
  const mode: Mode = v.config.mode ?? 'classic'
  const me = store.me()
  // a tournament duel is played as it was set up: there is nothing for its host to choose
  const cup = !!v.config.tournament
  // a match of one club against another is played as the two agreed it: its host may start it and nothing more
  const war = v.config.clubMatch
  const host = store.isHost() && !cup && !v.config.queue && !war
  // an open game: nobody hosts it, and it seats as many as its kind takes
  const queue = queueOf(v.config.queue)
  const full = v.players.length >= (queue?.seats ?? 8)
  if (queue && me) seatedIn = v.code
  const url = `${location.origin}/r/${v.code}`
  const hostName = store.player(v.hostId)?.name

  const copy: HTMLButtonElement = h('button', {
    type: 'button', class: 'quiet',
    onclick: async () => {
      try { await navigator.clipboard.writeText(url); copy.textContent = t('lobby.copied') } catch { copyBox(t('lobby.copy.prompt'), url) }
    },
  }, t('lobby.copy'))

  // ---------- who is here ----------
  // ranks come in a moment after the room is drawn: each person's seat keeps a slot for the badge, filled when it is known
  const people = v.players.filter(p => !p.bot).map(p => p.id)
  const slots = new Map<string, HTMLElement>()
  const fairText = h('span', null), fair = host && v.players.length >= 2 ? h('p', { class: 'fair' }, h('i', { 'aria-hidden': 'true' }), fairText) : null
  const showRanks = (): void => {
    const ranks = ranksFor(people, showRanks)
    for (const [id, slot] of slots) if (ranks[id] && !slot.firstChild) fillRankSlot(slot, ranks[id])
    if (!fair) return
    const how = fairness(fairPoints(v.players, ranks, v.config.teams))
    fair.className = `fair fair-${how}`
    fairText.textContent = t(`lobby.fair.${how}`)
  }
  const balance = () => {
    const ranks = ranksFor(people, showRanks)
    link.act({ a: 'sides', sides: balanceTeams(v.players.map(p => ({ id: p.id, points: seatPoints(p, ranks[p.id]) }))) })
  }
  const seat = (p: (typeof v.players)[number]) => {
    // in an open game a dropped connection keeps its seat for a moment: the seat is shown, dimmed, until they are back or it is given up
    const away = !!queue && !p.bot && !p.connected
    const face = portrait(p.body, p.color, p.paint ?? 0)
    return h('li', { class: (p.id === store.you ? 'you' : '') + (away ? ' away' : '') },
      face ? h('img', { class: 'face', src: face, alt: '', width: 288, height: 192 }) : h('span', { class: 'dot', style: `background:${css(p.color)}` }),
      h('div', { class: 'name' },
        h('span', { class: 'who', dir: 'auto' }, h('i', { class: 'dot', style: `background:${css(p.color)}` }), p.bot ? null : slots.set(p.id, h('span', { class: 'rank-slot' })).get(p.id)!, p.name),
        h('span', { class: 'meta' }, [td(`body.${p.body}.name`), p.id === v.hostId && t('lobby.meta.host'), p.bot ? t('lobby.meta.bot', { skill: t(`skill.${p.bot}`).toLowerCase() }) : '', p.id === store.you && t('lobby.meta.you'), away && td('open.reconnecting')].filter(Boolean).join(', '))),
      v.config.teams && p.team !== undefined && !war ? h('span', { class: `side side${p.team}` }, t(`team.${p.team}`)) : null,
      host && p.id !== store.you ? h('button', { type: 'button', class: 'tiny', 'aria-label': t('lobby.remove.label', { name: nm(p.name) }), onclick: () => link.act({ a: 'kick', target: p.id }) }, t('lobby.remove')) : null,
    )
  }
  // an open game played in teams shows its two sides apart, each under its name
  // so does a club match, each side under its club's tag, in the club's colour, even while nobody sits there
  const split = war ? [v.players.filter(p => p.team === 0), v.players.filter(p => p.team === 1)] : queue && v.config.teams ? sidesOf(v.players) : null
  const seats = split
    ? h('div', { class: 'sides' }, split.map((side, i) => h('div', null,
        h('h3', null, war ? clubTag((i ? war.b : war.a).tag, (i ? war.b : war.a).colour) : h('span', { class: `side side${i}` }, td(`team.${i}`)), h('small', null, td('open.side.count', { n: side.length, of: war ? war.size : queue!.seats / 2 }))),
        h('ul', { class: 'seats' }, side.map(seat)))))
    : h('ul', { class: 'seats' }, v.players.map(seat))
  const summary = t('lobby.summary', {
    mode: t(`mode.${mode}.name`), rounds: v.config.rounds, secs: v.config.turnSecs,
    map: v.config.custom ? t('lobby.summary.ownMap') : t(`map.${v.config.map ?? 'hills'}`).toLowerCase(),
    size: v.config.size === 'compact' ? t('lobby.summary.compact') : '', teams: v.config.teams ? t('lobby.summary.teams') : '',
    cash: v.config.cash ?? 1500, house: changed ? t('lobby.summary.house', { rules: changed }) : '',
  })
  showRanks()
  const players = [
    war && h('p', { class: 'note' }, td('lobby.war.note', { n: war.size })),
    seats,
    // every open game in sides has them made even by rank as it begins, so nobody picks one
    queue && v.config.teams && h('p', { class: 'note sides-note' }, td('open.squads.sides')),
    fair && h('div', { class: 'fair-row' }, fair, v.config.teams && v.players.length >= 3 ? h('button', { type: 'button', class: 'quiet', onclick: balance }, t('lobby.balance')) : null),
    host && h('div', { class: 'bots' }, h('span', null, t('lobby.addBot')),
      ([1, 2, 3] as const).map(s => h('button', { type: 'button', class: 'quiet', disabled: full, onclick: () => link.act({ a: 'addBot', skill: s }) }, t(`skill.${s}`)))),
    v.config.teams && me && me.team !== undefined && !war && !queue
      ? h('button', { type: 'button', class: 'quiet', onclick: () => link.act({ a: 'setup', team: me.team === 0 ? 1 : 0 }) }, t('lobby.team.switch', { mine: t(`team.${me.team}`), other: t(`team.${me.team === 0 ? 1 : 0}`) }))
      : null,
    h('div', { class: 'brief' }, h('strong', null, t('lobby.settings.summary')), h('p', null, summary)),
    // the wait for an open game can be long: these open over the room, and the seat is kept
    queue && me && elsewhere && h('div', { class: 'while-waiting' }, h('span', null, td('open.while')),
      (Object.keys(PANELS) as Panel[]).map(id => h('button', { type: 'button', class: 'quiet', onclick: () => elsewhere(id) }, td(PANELS[id])))),
  ]

  // ---------- your tank ----------
  /** one labelled group of choices */
  const group = (label: string, cls: string, kids: unknown, note?: string | null) =>
    h('div', { class: 'field' }, h('span', { class: 'label' }, label), h('div', { class: cls, role: 'group', 'aria-label': label }, kids as HTMLElement[]), note ? h('p', { class: 'note' }, note) : null)
  const taken = new Set(v.players.filter(p => p.id !== store.you).map(p => p.color))
  const counters = readCounters(), paintOpen = unlocked(counters), nextPaint = paintOpen.indexOf(false)
  const tank = me ? [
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
    h('p', { class: 'perk' }, h('strong', null, td(`body.${me.body}.name`)), ' ', td(`body.${me.body}.desc`)),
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
  ] : []

  // ---------- the match, for its host ----------
  /** a few choices side by side, one of them on */
  const seg = <T extends string | number>(label: string, value: T, options: readonly (readonly [T, string])[], set: (v: T) => void, cls = 'seg') =>
    group(label, cls, options.map(([id, text]) => h('button', { type: 'button', class: id === value ? 'on' : '', 'aria-pressed': String(id === value), onclick: () => { if (id !== value) set(id) } }, text)))
  /** something that is on or off */
  const flip = (label: string, on: boolean, set: (on: boolean) => void) =>
    h('label', { class: 'flip' }, h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), h('span', null, label))
  const config = (c: Parameters<typeof link.act>[0] extends infer A ? (A extends { a: 'config'; config: infer C } ? C : never) : never) => link.act({ a: 'config', config: c })
  const match = host ? [
    seg<Mode>(t('lobby.mode'), mode, MODES.map(id => [id, t(`mode.${id}.name`)] as const), id => config({ mode: id }), 'seg wrap'),
    h('p', { class: 'perk' }, t(`mode.${mode}.desc`)),
    v.config.custom
      ? h('p', { class: 'note' }, t('lobby.custom'), ' ', h('button', { type: 'button', class: 'quiet', onclick: () => link.act({ a: 'map', data: null }) }, t('lobby.custom.off')))
      : group(t('lobby.map'), 'maps', MAPS.map(id => {
          const src = mapThumb(id)
          return h('button', { type: 'button', class: id === v.config.map ? 'on' : '', 'aria-pressed': String(id === v.config.map), onclick: () => config({ map: id as MapId }) },
            src && h('img', { src, alt: '', width: 64, height: 64 }), h('span', null, t(`map.${id}`)))
        })),
    seg(t('lobby.size'), v.config.size ?? 'full', (['full', 'compact'] as const).map(id => [id, t(`lobby.size.${id}`)] as const), id => config({ size: id })),
    seg(t('lobby.rounds'), v.config.rounds, [3, 4, 5, 6, 8, 10].map(n => [n, String(n)] as const), n => config({ rounds: n })),
    seg(t('lobby.turnTime'), v.config.turnSecs, [15, 25, 40, 60, 90].map(n => [n, t('unit.secs', { n })] as const), n => config({ turnSecs: n })),
    seg(t('lobby.cash'), v.config.cash ?? 1500, CASH_CHOICES.map(n => [n, `$${n}`] as const), n => config({ cash: n })),
    h('div', { class: 'flips' },
      flip(t('lobby.teams'), v.config.teams, on => config({ teams: on })),
      bankOn({ ...v.config, bank: true }) && flip(t('lobby.bank'), v.config.bank !== false, on => config({ bank: on })),
      flip(t('lobby.open'), !!v.config.open, on => config({ open: on }))),
  ] : []
  const shells = WEAPON_IDS.filter(id => id !== 'slug')
  const house = host ? [
    changed ? h('p', { class: 'perk' }, changed) : null,
    ...RULE_KEYS.map(key => seg(t(`rule.${key}`), rules[key] as string, RULE_CHOICES[key].map(id => [id as string, td(`rule.${key}.${id}`)] as const), id => config({ rules: { ...rules, [key]: id } as Rules }))),
    h('div', { class: 'field' },
      h('span', { class: 'label' }, t('lobby.shells'), h('small', null, t('lobby.shells.count', { on: shells.length - rules.banned.length, total: shells.length }))),
      h('div', { class: 'shells', role: 'group', 'aria-label': t('lobby.shells') }, shells.map(id => {
        const on = !rules.banned.includes(id)
        return h('button', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), onclick: () => config({ rules: { ...rules, banned: on ? [...rules.banned, id] : rules.banned.filter(b => b !== id) } }) },
          h('img', { src: art('shell', id), alt: '', width: 40, height: 40, loading: 'lazy' }), h('span', null, t(`weapon.${id}.name`)))
      }))),
  ] : []

  const short = mode === 'range' ? v.players.length !== 1 : v.players.length < 2
  // in a club match the sides must be level: whoever is seated is told why it has not begun, and a visitor that they only watch
  const wait = war ? warWait(v.players) : null
  const start = war
    ? [store.isHost() ? h('button', { type: 'button', class: 'primary big', disabled: !!wait, onclick: () => link.act({ a: 'start' }) }, t('lobby.start'))
        : h('p', { class: 'note waiting' }, !me ? td('lobby.war.watching') : hostName ? t('lobby.waiting', { host: nm(hostName) }) : t('lobby.waiting.host')),
       wait && h('p', { class: 'note' }, td(wait))]
    : host
    ? [h('button', { type: 'button', class: 'primary big', disabled: short || (v.config.teams && new Set(v.players.map(p => p.team)).size < 2), onclick: () => link.act({ a: 'start' }) }, t('lobby.start')),
       short && h('p', { class: 'note' }, t(mode === 'range' ? 'lobby.range.one' : 'lobby.needTwo'))]
    : queue ? [me ? openFoot(link, queue)
        // someone watching is seated only as they come in: when a seat has come free, they are offered the way in again
        : sit && v.players.length < queue.seats && !v.check ? h('button', { type: 'button', class: 'primary big', onclick: sit }, td('open.sit'))
        : h('p', { class: 'note waiting' }, td(seatedIn === v.code ? 'open.leftOut' : 'open.full'))]
    : [h('p', { class: 'note waiting' }, cup ? t('cup.waiting') : me ? (hostName ? t('lobby.waiting', { host: nm(hostName) }) : t('lobby.waiting.host')) : t('lobby.full'))]

  // a logged-in player is told what they will start with, and that bringing more than the room gives makes the match unrated
  const cash = v.config.cash ?? 1500
  // the room never says what anyone's account holds: this is the player's own figure, as their browser last heard it
  const held = account()?.bank
  const bank = me && held !== undefined && !cup
    ? h('p', { class: 'note bank-note' }, !bankOn(v.config) ? t('lobby.bank.off', { money: held.toLocaleString('en-US') })
      // an open game is played on the room's money, whatever an account holds
      : t(held > cash && !queue ? 'lobby.bank.more' : 'lobby.bank.less', { money: held.toLocaleString('en-US'), start: (queue ? cash : Math.max(cash, held)).toLocaleString('en-US') }))
    : null

  // ---------- the screen: a head and a foot that stay put, and one page between them ----------
  const offered = lobbyTabs(host, !!me)
  tabNow = keepTab(tabNow, offered)
  const pages: Record<LobbyTab, unknown[]> = { players, tank, match, rules: house }
  const page: HTMLElement = h('div', { class: `page page-${tabNow}`, role: 'tabpanel', onscroll: () => { scrolled = page.scrollTop } }, pages[tabNow] as HTMLElement[])
  const badge: Partial<Record<LobbyTab, string>> = { players: String(v.players.length), rules: rules.banned.length || changed ? '•' : '' }
  const tabs = offered.length > 1 && h('div', { class: 'tabs lobby-tabs', role: 'tablist', style: `grid-template-columns:repeat(${offered.length},1fr)` }, offered.map(id =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === tabNow), onclick: () => { if (id === tabNow) return; tabNow = id; scrolled = 0; el.replaceWith(lobbyScreen(link, leave, elsewhere, sit)) } },
      t(`lobby.tab.${id}`), badge[id] ? h('small', null, badge[id]!) : null)))
  const el: HTMLElement = h('aside', { class: 'panel lobby' },
    h('header', null, h('div', null, queue ? h('h2', { class: 'kind' }, td('open.title', { kind: td(`open.${queue.id}.name`) })) : h('h2', null, t('lobby.room'), ' ', h('span', { class: 'code', dir: 'ltr' }, v.code)),
      h('p', { class: 'note' }, queue ? td('open.seats', { n: v.players.length, seats: queue.seats }) : t('lobby.seats', { n: v.players.length }))), copy),
    tabs, page,
    h('footer', null, bank, ...start, h('button', { type: 'button', class: 'link', onclick: leave }, t('leave.room'))),
  )
  // a change redraws the whole screen: put the page back where it was
  if (scrolled > 0) requestAnimationFrame(() => { page.scrollTop = scrolled })
  return el
}
