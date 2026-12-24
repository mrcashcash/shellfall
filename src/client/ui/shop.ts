import { coach } from '../coach'
import './shop.css'
import { picture } from './art'
import type { ItemId, WeaponId } from '../../shared/types'
import { FUEL_UNITS, ITEMS, ITEM_IDS, UPGRADES, UPGRADE_IDS, WEAPONS } from '../../shared/weapons'
import { audio } from '../audio'
import { css, h } from '../dom'
import { nm, t } from '../i18n'
import type { Link } from '../net'
import { replayLinkButton } from '../replayPage'
import { SHELF, shellFacts } from './shelf'
import { store } from '../store'

export function shopScreen(link: Link): HTMLElement {
  const v = store.view!
  const me = store.me()
  const ready = v.ready.includes(store.you)
  const survivor = v.lastSurvivor && store.player(v.lastSurvivor)

  const buy = (price: number, pack: number, fuel = false) => (fuel ? t('shop.buy.fuel', { n: FUEL_UNITS, price }) : pack === 1 ? t('shop.buy.one', { price }) : t('shop.buy.many', { n: pack, price }))
  const last = me?.bought?.[me.bought.length - 1]
  const nameOf = (id: string) => t(`${id in WEAPONS ? 'weapon' : id in ITEMS ? 'item' : 'upgrade'}.${id}.name` as Parameters<typeof t>[0])
  const card = (id: WeaponId | ItemId, name: string, desc: string, price: number, label: string, owned: number, facts: [string, string][] = []) =>
    h('li', { class: me && me.money < price ? 'dear' : '' },
      h('div', { class: 'shot' }, picture(id in WEAPONS ? 'shell' : 'gear', id)),
      h('div', { class: 'top' }, h('strong', null, name), h('span', { class: 'own' }, owned > 0 ? t('shop.have', { n: owned }) : '')),
      h('p', null, desc),
      facts.length ? h('dl', { class: 'stats' }, facts.map(([k, v]) => h('div', null, h('dt', null, t(`shop.stat.${k}` as Parameters<typeof t>[0])), h('dd', null, v)))) : null,
      h('button', {
        type: 'button', disabled: !me || ready || me.money < price,
        onclick: () => { audio.buy(); link.act({ a: 'buy', item: id }) },
      }, label),
    )

  // the walk-through passes through here once: reaching the shop is a step, and so is buying something
  const owned = me ? Object.values(me.ammo).reduce((a, n) => a + (Number.isFinite(n) ? n : 0), 0) + Object.values(me.items).reduce((a, n) => a + n, 0) + Object.values(me.upgrades ?? {}).reduce((a, n) => a + (n ?? 0), 0) : 0
  const seen = { heading: 0, elevation: 0, power: 0, fired: 0, bought: owned, phase: 'shop' }
  if (me) while (coach.see(seen)) { /* the shop step, then the buying step if something was bought */ }
  const teach = me && coach.step() === 'buy'

  return h('section', { class: 'panel shop' + (teach ? ' teaching' : '') },
    teach && h('p', { class: 'shop-tip', role: 'status' }, t('tip.shop.buy'), ' ', h('button', { type: 'button', class: 'link', onclick: (e: Event) => { coach.skip(); (e.currentTarget as HTMLElement).parentElement!.remove() } }, t('tip.skip'))),
    h('header', null,
      h('div', null,
        h('h2', null, t('shop.title', { round: v.round + 1, rounds: v.config.rounds })),
        h('p', { class: 'note' }, v.lastTeam !== null && v.lastTeam !== undefined ? t('shop.last.team', { team: t(v.lastTeam === 0 ? 'team.0' : 'team.1') }) : survivor ? t('shop.last.survivor', { name: nm(survivor.name) }) : t('shop.last.nobody')),
      ),
      me && h('div', { class: 'money' }, `$${me.money}`),
    ),
    h('table', { class: 'recap' },
      h('thead', null, h('tr', null, [t('shop.col.last'), t('col.damage'), t('col.kills'), t('shop.col.earned'), t('col.score'), ''].map(text => h('th', { scope: 'col' }, text)))),
      h('tbody', null, [...v.players].sort((a, b) => b.score - a.score).map(p => h('tr', { class: p.id === store.you ? 'me' : '' },
        h('th', { scope: 'row' }, h('span', { class: 'dot', style: `background:${css(p.color)}` }), h('bdi', null, p.name), p.id === v.lastSurvivor ? t('shop.survived') : ''),
        h('td', null, String(p.roundDmg ?? 0)),
        h('td', null, String(p.roundKills ?? 0)),
        h('td', null, `$${p.roundEarned ?? 0}`),
        h('td', null, String(p.score)),
        h('td', { class: 'state' }, p.bot || v.ready.includes(p.id) ? t('shop.state.ready') : p.connected ? t('shop.state.shopping') : t('shop.state.away')),
      ))),
    ),
    replayLinkButton(),
    me
      ? [
          h('h3', null, t('shop.shells')),
          ...SHELF.flatMap(([group, ids]) => {
            const open = ids.filter(id => !(v.config.rules?.banned ?? []).includes(id))
            return open.length ? [
              h('h4', null, t(`shop.group.${group}` as Parameters<typeof t>[0])),
              h('ul', { class: 'goods' }, open.map(id => {
                const w = WEAPONS[id]
                return card(id, t(`weapon.${id}.name`), t(`weapon.${id}.desc`), w.price, buy(w.price, w.pack), me.ammo[id], shellFacts(id))
              })),
            ] : []
          }),
          h('h3', null, t('shop.upgrades'), h('span', { class: 'note' }, t('shop.upgrades.note'))),
          h('ul', { class: 'goods' }, UPGRADE_IDS.filter(id => id !== 'loader' || !(v.config.rules?.banned ?? []).includes('heavy')).map(id => {
            const up = UPGRADES[id], level = me.upgrades?.[id] ?? 0, price = up.prices[level]
            return h('li', { class: price !== undefined && me.money < price ? 'dear' : '' },
              h('div', { class: 'shot' }, picture('up', id)),
              h('div', { class: 'top' }, h('strong', null, t(`upgrade.${id}.name`)), h('span', { class: 'own' }, t('shop.level', { level, max: up.prices.length }))),
              h('p', null, t(`upgrade.${id}.desc`)),
              h('button', { type: 'button', disabled: ready || price === undefined || me.money < price, onclick: () => { audio.buy(); link.act({ a: 'buy', item: id }) } },
                price === undefined ? t('shop.upgrade.full') : t('shop.upgrade.buy', { price })),
            )
          })),
          h('h3', null, t('shop.gear')),
          h('ul', { class: 'goods' }, ITEM_IDS.map(id => {
            const it = ITEMS[id]
            return card(id, t(`item.${id}.name`), t(`item.${id}.desc`), it.price, buy(it.price, it.pack, id === 'fuel'), me.items[id] ?? 0)
          })),
        ]
      : h('p', { class: 'note' }, t('shop.watching')),
    h('footer', null,
      h('span', { class: 'clock', 'data-clock': '' }, t('unit.secs', { n: store.secondsLeft() })),
      me && h('button', { type: 'button', class: 'undo', disabled: ready || !last, onclick: () => link.act({ a: 'undo' }) },
        last ? t('shop.undo', { name: nameOf(last.item), price: last.price }) : t('shop.undo.none')),
      me && h('button', { type: 'button', class: 'primary big', disabled: ready, onclick: () => link.act({ a: 'ready' }) },
        ready ? t('shop.ready.done') : t('shop.ready')),
    ),
  )
}
