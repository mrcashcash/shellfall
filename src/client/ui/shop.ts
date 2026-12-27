import { gearDef, gearDescription, gearEffect, trackFuel, upgradeDef, weaponDef, weaponEffect } from '../../shared/balance'
import { coach } from '../coach'
import './shop.css'
import { picture } from './art'
import type { ItemId, WeaponId } from '../../shared/types'
import { ITEMS, ITEM_IDS, PATCH_POINTS, UPGRADE_IDS, WEAPONS } from '../../shared/weapons'
import { audio } from '../audio'
import { css, h } from '../dom'
import { nm, t } from '../i18n'
import type { Link } from '../net'
import { replayLinkButton } from '../replayPage'
import { SHELF, shellFacts } from './shelf'
import { store } from '../store'
import { keepShopTab, shopTabs, shortBy, type ShopTab } from './shopTabs'

/** the page of the supply stop in use and how far down it is scrolled: kept across the redraw every purchase brings */
let tabNow: ShopTab = 'shells', scrolled = 0, roundSeen = -1
import { balanceOf, firstStop, priced } from '../../shared/match'
import { tankPicker } from './tankPicker'
import { moneyText } from '../../shared/hudBits'

export function shopScreen(link: Link): HTMLElement {
  const v = store.view!
  const me = store.me()
  const ready = v.ready.includes(store.you)
  /** the stop before the first round: there is no round to look back on, the tank can still be changed, and only players with an account buy */
  const first = firstStop(v), guest = first && !!me && !me.member
  /** what this room charges: the operator may have set the whole shop dearer or cheaper */
  const balance = balanceOf(v.config)
  const cost = (base: number) => priced(v.config, base)
  const survivor = v.lastSurvivor && store.player(v.lastSurvivor)

  const buy = (price: number, pack: number, fuel = false) => (fuel ? t('shop.buy.fuel', { n: gearEffect('fuel', 'units', balance), price }) : pack === 1 ? t('shop.buy.one', { price }) : t('shop.buy.many', { n: pack, price }))
  const last = me?.bought?.[me.bought.length - 1]
  const nameOf = (id: string) => t(`${id in WEAPONS ? 'weapon' : id in ITEMS ? 'item' : 'upgrade'}.${id}.name` as Parameters<typeof t>[0])
  const card = (id: WeaponId | ItemId, name: string, desc: string, price: number, label: string, owned: number, facts: [string, string][] = []) =>
    h('li', { class: me && me.money < price ? 'dear' : '' },
      h('div', { class: 'shot' }, picture(id in WEAPONS ? 'shell' : 'gear', id)),
      h('div', { class: 'top' }, h('strong', null, name), h('span', { class: 'own' }, owned > 0 ? t('shop.have', { n: owned }) : '')),
      h('p', null, desc),
      facts.length ? h('dl', { class: 'stats' }, facts.map(([k, v]) => h('div', null, h('dt', null, t(`shop.stat.${k}` as Parameters<typeof t>[0])), h('dd', null, v)))) : null,
      h('button', {
        // a guest before the first round is shown the shelves and sold nothing
        type: 'button', disabled: !me || ready || guest || me.money < price,
        onclick: () => { audio.buy(); link.act({ a: 'buy', item: id }) },
      }, me && shortBy(me.money, price) ? t('shop.short', { n: shortBy(me.money, price) }) : label),
    )

  // the walk-through passes through here once: reaching the shop is a step, and so is buying something
  const owned = me ? Object.values(me.ammo).reduce((a, n) => a + (Number.isFinite(n) ? n : 0), 0) + Object.values(me.items).reduce((a, n) => a + n, 0) + Object.values(me.upgrades ?? {}).reduce((a, n) => a + (n ?? 0), 0) : 0
  const seen = { heading: 0, elevation: 0, power: 0, fired: 0, bought: owned, phase: 'shop' }
  if (me) while (coach.see(seen)) { /* the shop step, then the buying step if something was bought */ }
  const teach = me && coach.step() === 'buy'

  // ---------- the pages ----------
  const banned = v.config.rules?.banned ?? []
  const recap = [
    h('table', { class: 'recap' },
      h('thead', null, h('tr', null, [t('shop.col.last'), t('col.damage'), t('col.kills'), t('shop.col.earned'), t('col.score'), ''].map(text => h('th', { scope: 'col' }, text)))),
      h('tbody', null, [...v.players].sort((a, b) => b.score - a.score).map(p => h('tr', { class: p.id === store.you ? 'me' : '' },
        h('th', { scope: 'row' }, h('span', { class: 'dot', style: `background:${css(p.color)}` }), h('bdi', null, p.name), p.id === v.lastSurvivor ? t('shop.survived') : ''),
        h('td', null, String(p.roundDmg ?? 0)),
        h('td', null, String(p.roundKills ?? 0)),
        h('td', null, moneyText(p.roundEarned ?? 0), p.roundPaid ? h('small', { class: 'insured' }, ' ', t('shop.insured', { n: p.roundPaid })) : null),
        h('td', null, String(p.score)),
        h('td', { class: 'state' }, p.bot || v.ready.includes(p.id) ? t('shop.state.ready') : p.connected ? t('shop.state.shopping') : t('shop.state.away')),
      ))),
    ),
    replayLinkButton(),
    !me && h('p', { class: 'note' }, t('shop.watching')),
  ]
  const pages: Record<ShopTab, () => unknown[]> = {
    shells: () => SHELF.flatMap(([group, ids]) => {
      const open = ids.filter(id => !banned.includes(id))
      return open.length ? [
        h('h4', null, t(`shop.group.${group}` as Parameters<typeof t>[0])),
        h('ul', { class: 'goods' }, open.map(id => {
          const w = weaponDef(id, balance)
          const desc = id === 'patch' ? t('shop.patch.desc', { n: weaponEffect(id, PATCH_POINTS, balance) }) : t(`weapon.${id}.desc`)
          return card(id, t(`weapon.${id}.name`), desc, cost(w.price), buy(cost(w.price), w.pack), me!.ammo[id], shellFacts(id, cost, balance))
        })),
      ] : []
    }),
    upgrades: () => [
      h('p', { class: 'note lead' }, t('shop.upgrades'), t('shop.upgrades.note'), '.'),
      h('ul', { class: 'goods' }, UPGRADE_IDS.filter(id => id !== 'loader' || !banned.includes('heavy')).map(id => {
        const up = upgradeDef(id, balance), level = me!.upgrades?.[id] ?? 0, base = up.prices[level], price = base === undefined ? undefined : cost(base)
        return h('li', { class: price !== undefined && me!.money < price ? 'dear' : price === undefined ? 'full' : '' },
          h('div', { class: 'shot' }, picture('up', id)),
          h('div', { class: 'top' }, h('strong', null, t(`upgrade.${id}.name`))),
          h('p', null, t(`upgrade.${id}.desc`, { n: up.step, pct: Math.round(up.step * 1000) / 10, fuel: trackFuel(balance) })),
          // one pip a level, so how far an upgrade has gone shows at a glance
          h('div', { class: 'pips', role: 'img', 'aria-label': t('shop.level', { level, max: up.prices.length }) }, up.prices.map((_, i) => h('i', { class: i < level ? 'on' : '' })), h('small', null, t('shop.level', { level, max: up.prices.length }))),
          h('button', { type: 'button', disabled: ready || guest || price === undefined || me!.money < price, onclick: () => { audio.buy(); link.act({ a: 'buy', item: id }) } },
            price === undefined ? t('shop.upgrade.full') : shortBy(me!.money, price) ? t('shop.short', { n: shortBy(me!.money, price) }) : t('shop.upgrade.buy', { price })),
        )
      })),
    ],
    gear: () => [h('ul', { class: 'goods' }, ITEM_IDS.filter(id => id !== 'discharger' || !banned.includes('smoke')).map(id => {
      const it = gearDef(id, balance)
      return card(id, t(`item.${id}.name`), gearDescription(id, balance), cost(it.price), buy(cost(it.price), it.pack, id === 'fuel'), me!.items[id] ?? 0)
    }))],
    round: () => recap,
    tank: () => [h('div', { class: 'lobby tank-pick' }, tankPicker(link, me!, v.players, balance))],
  }

  // ---------- the screen: a head and a foot that stay put, and one page between them ----------
  const offered = shopTabs(!!me, first)
  // every supply stop opens on the shells again; a guest before the first round, who cannot buy yet, on their tank
  if (roundSeen !== v.round) { roundSeen = v.round; tabNow = offered.find(id => id === (guest ? 'tank' : 'shells')) ?? offered[0]; scrolled = 0 }
  tabNow = keepShopTab(tabNow, offered)
  const page: HTMLElement = h('div', { class: `page page-${tabNow}`, role: 'tabpanel', onscroll: () => { scrolled = page.scrollTop } }, pages[tabNow]() as HTMLElement[])
  const waiting = v.players.filter(p => p.bot || v.ready.includes(p.id)).length
  const tabs = offered.length > 1 && h('div', { class: 'tabs shop-tabs', role: 'tablist', style: `grid-template-columns:repeat(${offered.length},1fr)` }, offered.map(id =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === tabNow), onclick: () => { if (id === tabNow) return; tabNow = id; scrolled = 0; el.replaceWith(shopScreen(link)) } }, t(`shop.tab.${id}`))))
  const el: HTMLElement = h('section', { class: 'panel shop' + (teach ? ' teaching' : '') },
    h('header', null,
      h('div', null,
        h('h2', null, t('shop.title', { round: v.round + 1, rounds: v.config.rounds })),
        h('p', { class: 'note' }, first ? t(guest ? 'shop.first.tank' : me ? 'shop.first' : 'shop.first.watching') : v.lastTeam !== null && v.lastTeam !== undefined ? t('shop.last.team', { team: t(v.lastTeam === 0 ? 'team.0' : 'team.1') }) : survivor ? t('shop.last.survivor', { name: nm(survivor.name) }) : t('shop.last.nobody')),
      ),
      me && h('div', { class: 'wallet' }, h('small', null, t('shop.wallet')), h('div', { class: 'money' }, moneyText(me.money))),
    ),
    teach && h('p', { class: 'shop-tip', role: 'status' }, t('tip.shop.buy'), ' ', h('button', { type: 'button', class: 'link', onclick: (e: Event) => { coach.skip(); (e.currentTarget as HTMLElement).parentElement!.remove() } }, t('tip.skip'))),
    guest && h('p', { class: 'shop-tip', role: 'status' }, t('shop.first.guest')),
    tabs, page,
    h('footer', null,
      h('div', { class: 'wait' },
        h('span', { class: 'clock', 'data-clock': '' }, t('unit.secs', { n: store.secondsLeft() })),
        // who is ready: a dot each, lit once they are
        h('span', { class: 'who', title: t('shop.waiting', { n: waiting, total: v.players.length }), 'aria-label': t('shop.waiting', { n: waiting, total: v.players.length }) },
          v.players.map(p => h('i', { class: p.bot || v.ready.includes(p.id) ? 'on' : '', style: `--c:${css(p.color)}` })))),
      me && h('button', { type: 'button', class: 'undo', disabled: ready || !last, onclick: () => link.act({ a: 'undo' }) },
        last ? t('shop.undo', { name: nameOf(last.item), price: last.price }) : t('shop.undo.none')),
      me && h('button', { type: 'button', class: 'primary big', disabled: ready, onclick: () => link.act({ a: 'ready' }) },
        ready ? t(guest ? 'shop.ready.guest' : 'shop.ready.done') : t(first ? 'shop.ready.first' : 'shop.ready')),
    ),
  )
  // a purchase redraws the whole screen: put the page back where it was
  if (scrolled > 0) requestAnimationFrame(() => { page.scrollTop = scrolled })
  return el
}
