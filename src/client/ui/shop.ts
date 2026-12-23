import type { ItemId, WeaponId } from '../../shared/types'
import { ITEMS, ITEM_IDS, WEAPONS, WEAPON_IDS } from '../../shared/weapons'
import { TEAM_NAMES } from '../../shared/match'
import { audio } from '../audio'
import { css, h } from '../dom'
import type { Link } from '../net'
import { store } from '../store'

export function shopScreen(link: Link): HTMLElement {
  const v = store.view!
  const me = store.me()
  const ready = v.ready.includes(store.you)
  const survivor = v.lastSurvivor && store.player(v.lastSurvivor)

  const card = (id: WeaponId | ItemId, name: string, desc: string, price: number, pack: string, owned: number) =>
    h('li', null,
      h('div', { class: 'top' }, h('strong', null, name), h('span', { class: 'own' }, owned > 0 ? `have ${owned}` : '')),
      h('p', null, desc),
      h('button', {
        type: 'button', disabled: !me || ready || me.money < price,
        onclick: () => { audio.buy(); link.act({ a: 'buy', item: id }) },
      }, `Buy ${pack} for $${price}`),
    )

  return h('section', { class: 'panel shop' },
    h('header', null,
      h('div', null,
        h('h2', null, `Supply stop before round ${v.round + 1} of ${v.config.rounds}`),
        h('p', { class: 'note' }, v.lastTeam !== null && v.lastTeam !== undefined ? `The ${TEAM_NAMES[v.lastTeam]} took the last round.` : survivor ? `${survivor.name} survived the last round.` : 'Nobody survived the last round.'),
      ),
      me && h('div', { class: 'money' }, `$${me.money}`),
    ),
    h('table', { class: 'recap' },
      h('thead', null, h('tr', null, ['Last round', 'Damage', 'Kills', 'Earned', 'Score', ''].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', null, [...v.players].sort((a, b) => b.score - a.score).map(p => h('tr', { class: p.id === store.you ? 'me' : '' },
        h('th', { scope: 'row' }, h('span', { class: 'dot', style: `background:${css(p.color)}` }), p.name, p.id === v.lastSurvivor ? ' (survived)' : ''),
        h('td', null, String(p.roundDmg ?? 0)),
        h('td', null, String(p.roundKills ?? 0)),
        h('td', null, `$${p.roundEarned ?? 0}`),
        h('td', null, String(p.score)),
        h('td', { class: 'state' }, p.bot || v.ready.includes(p.id) ? 'Ready' : p.connected ? 'Shopping' : 'Away'),
      ))),
    ),
    me
      ? [
          h('h3', null, 'Shells'),
          h('ul', { class: 'goods' }, WEAPON_IDS.filter(id => id !== 'slug').map(id => {
            const w = WEAPONS[id]
            return card(id, w.name, w.desc, w.price, w.pack === 1 ? 'one' : `${w.pack}`, me.ammo[id])
          })),
          h('h3', null, 'Gear'),
          h('ul', { class: 'goods' }, ITEM_IDS.map(id => {
            const it = ITEMS[id]
            return card(id, it.name, it.desc, it.price, id === 'fuel' ? '30 units' : it.pack === 1 ? 'one' : `${it.pack}`, me.items[id] ?? 0)
          })),
        ]
      : h('p', { class: 'note' }, 'You are watching this match.'),
    h('footer', null,
      h('span', { class: 'clock', 'data-clock': '' }, `${store.secondsLeft()} s`),
      me && h('button', { type: 'button', class: 'primary big', disabled: ready, onclick: () => link.act({ a: 'ready' }) },
        ready ? 'Ready. Waiting for the others' : 'Ready for the next round'),
    ),
  )
}
