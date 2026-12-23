import { CASH_CHOICES, MAPS, MAP_NAMES, PALETTE, TEAM_NAMES } from '../../shared/match'
import type { MapId } from '../../shared/types'
import { BODIES } from '../../shared/weapons'
import { css, h } from '../dom'
import type { Link } from '../net'
import { BODY_NAMES } from '../scene/models'
import { store } from '../store'

const SKILL = ['', 'Easy', 'Steady', 'Sharp']

export function lobbyScreen(link: Link, leave: () => void): HTMLElement {
  const v = store.view!
  const me = store.me()
  const host = store.isHost()
  const full = v.players.length >= 8
  const url = `${location.origin}/r/${v.code}`
  const hostName = store.player(v.hostId)?.name ?? 'the host'

  const copy: HTMLButtonElement = h('button', {
    type: 'button', class: 'quiet',
    onclick: async () => {
      try { await navigator.clipboard.writeText(url); copy.textContent = 'Link copied' } catch { prompt('Copy this link', url) }
    },
  }, 'Copy invite link')

  const seats = h('ul', { class: 'seats' }, v.players.map(p => h('li', { class: p.id === store.you ? 'you' : '' },
    h('span', { class: 'dot', style: `background:${css(p.color)}` }),
    h('span', { class: 'who' }, p.name),
    v.config.teams && p.team !== undefined ? h('span', { class: `side side${p.team}` }, TEAM_NAMES[p.team]) : null,
    h('span', { class: 'meta' }, [p.id === v.hostId && 'host', p.bot ? `bot, ${SKILL[p.bot].toLowerCase()}` : '', p.id === store.you && 'you'].filter(Boolean).join(', ') || BODY_NAMES[p.body]),
    host && p.id !== store.you ? h('button', { type: 'button', class: 'tiny', 'aria-label': `Remove ${p.name}`, onclick: () => link.act({ a: 'kick', target: p.id }) }, 'Remove') : null,
  )))

  const taken = new Set(v.players.filter(p => p.id !== store.you).map(p => p.color))
  const mine = me && h('section', null,
    h('h3', null, 'Your tank'),
    h('div', { class: 'swatches', role: 'group', 'aria-label': 'Colour' }, PALETTE.map(c => h('button', {
      type: 'button', class: 'swatch' + (me.color === c ? ' on' : ''), style: `background:${css(c)}`, disabled: taken.has(c),
      'aria-label': `Colour ${css(c)}`, 'aria-pressed': String(me.color === c), onclick: () => link.act({ a: 'setup', color: c }),
    }))),
    h('div', { class: 'bodies', role: 'group', 'aria-label': 'Tank body' }, BODY_NAMES.map((n, i) => h('button', {
      type: 'button', class: me.body === i ? 'on' : '', 'aria-pressed': String(me.body === i), onclick: () => link.act({ a: 'setup', body: i }),
    }, n))),
    h('p', { class: 'note' }, BODIES[me.body].desc),
    v.config.teams && me.team !== undefined
      ? h('button', { type: 'button', class: 'quiet', onclick: () => link.act({ a: 'setup', team: me.team === 0 ? 1 : 0 }) }, `You are with the ${TEAM_NAMES[me.team]}. Switch to the ${TEAM_NAMES[1 - me.team]}`)
      : null,
  )

  const pick = (label: string, value: number, options: [number, string][], set: (n: number) => void) =>
    h('label', { class: 'pick' }, label, h('select', { onchange: (e: Event) => set(Number((e.target as HTMLSelectElement).value)) },
      options.map(([n, text]) => h('option', { value: n, selected: n === value }, text))))

  const settings = host
    ? h('section', null,
        h('h3', null, 'Match'),
        h('div', { class: 'row' },
          pick('Rounds', v.config.rounds, [3, 4, 5, 6, 8, 10].map(n => [n, String(n)]), n => link.act({ a: 'config', config: { rounds: n } })),
          pick('Turn time', v.config.turnSecs, [15, 25, 40, 60, 90].map(n => [n, `${n} s`]), n => link.act({ a: 'config', config: { turnSecs: n } })),
        ),
        h('div', { class: 'row' },
          h('label', { class: 'pick' }, 'Map', h('select', { onchange: (e: Event) => link.act({ a: 'config', config: { map: (e.target as HTMLSelectElement).value as MapId } }) },
            MAPS.map(id => h('option', { value: id, selected: id === v.config.map }, MAP_NAMES[id])))),
          h('label', { class: 'pick check' }, h('input', { type: 'checkbox', checked: v.config.teams, onchange: (e: Event) => link.act({ a: 'config', config: { teams: (e.target as HTMLInputElement).checked } }) }), 'Two teams'),
        ),
        h('div', { class: 'row' },
          h('label', { class: 'pick' }, 'Size', h('select', { onchange: (e: Event) => link.act({ a: 'config', config: { size: (e.target as HTMLSelectElement).value as 'full' | 'compact' } }) },
            ([['full', 'Full'], ['compact', 'Compact island']] as const).map(([id, text]) => h('option', { value: id, selected: id === (v.config.size ?? 'full') }, text)))),
          pick('Start cash', v.config.cash ?? 1500, CASH_CHOICES.map(n => [n, `$${n}`]), n => link.act({ a: 'config', config: { cash: n } })),
        ),
        h('label', { class: 'pick check' }, h('input', { type: 'checkbox', checked: !!v.config.open, onchange: (e: Event) => link.act({ a: 'config', config: { open: (e.target as HTMLInputElement).checked } }) }), 'List this room so anyone can join'),
        h('div', { class: 'bots' }, h('span', null, 'Add a bot'),
          ([1, 2, 3] as const).map(s => h('button', { type: 'button', class: 'quiet', disabled: full, onclick: () => link.act({ a: 'addBot', skill: s }) }, SKILL[s]))),
      )
    : h('p', { class: 'note' }, `${v.config.rounds} rounds, ${v.config.turnSecs} seconds a turn, on ${MAP_NAMES[v.config.map ?? 'hills'].toLowerCase()}${v.config.size === 'compact' ? ' (compact)' : ''}${v.config.teams ? ', in two teams' : ''}, starting with $${v.config.cash ?? 1500}.`)

  const start = host
    ? [h('button', { type: 'button', class: 'primary big', disabled: v.players.length < 2 || (v.config.teams && new Set(v.players.map(p => p.team)).size < 2), onclick: () => link.act({ a: 'start' }) }, 'Start match'),
       v.players.length < 2 && h('p', { class: 'note' }, 'Add a bot or invite someone to start.')]
    : h('p', { class: 'note' }, me ? `Waiting for ${hostName} to start.` : 'This room is full. You can watch once the match starts.')

  return h('aside', { class: 'panel lobby' },
    h('header', null, h('div', null, h('h2', null, 'Room ', h('span', { class: 'code' }, v.code)), h('p', { class: 'note' }, `${v.players.length} of 8 seats taken`)), copy),
    seats, mine, settings, start,
    h('button', { type: 'button', class: 'link', onclick: leave }, 'Leave room'),
  )
}
