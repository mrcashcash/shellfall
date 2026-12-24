import { art, picture } from './art'
import { confirmBox } from './dialog'
import { needsShop, type Snap } from '../../shared/tutorial'
import { coach } from '../coach'
import { ELEV_MAX, ELEV_MIN, POWER_MAX, POWER_MIN, RANGE_SHOTS, WIND_MAX } from '../../shared/constants'
import { GEAR } from '../../shared/match'
import type { WeaponId } from '../../shared/types'
import { UPGRADE_IDS, WEAPON_IDS } from '../../shared/weapons'
import { audio } from '../audio'
import { css, h } from '../dom'
import { nm, t, td } from '../i18n'
import type { Game } from '../game'
import { grain, shotCam } from '../scene/show/setting'
import { store } from '../store'

export interface Hud { el: HTMLElement; /** kept outside the HUD so messages also show in the lobby and shop */ toasts: HTMLElement; update(): void; toast(text: string): void; tick(): void }

const DEG = 180 / Math.PI
const SVG = 'http://www.w3.org/2000/svg'
function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  return el
}

/** The in-match overlay: who is alive, whose turn, the wind, and the gunner's controls. */
export function createHud(game: Game, leave: () => void, pick: (target: string) => void = () => {}): Hud {
  const strip = h('ul', { class: 'strip' })
  const bannerText = h('span', null)
  const clock = h('span', { class: 'clock' })
  const banner = h('div', { class: 'banner', 'aria-live': 'polite' }, bannerText, clock)

  const arrow = svg('g', {})
  arrow.append(svg('path', { d: 'M0 -22 L9 -6 L3 -6 L3 22 L-3 22 L-3 -6 L-9 -6 Z', fill: 'currentColor' }))
  const dial = svg('svg', { viewBox: '-30 -30 60 60', width: 56, height: 56, 'aria-hidden': 'true' })
  dial.append(svg('circle', { r: 27, fill: 'none', stroke: 'currentColor', 'stroke-opacity': 0.3, 'stroke-width': 1.5 }), arrow)
  const windText = h('span', null)
  const nextText = h('small', { title: t('hud.wind.next.title') })
  const wind = h('div', { class: 'wind', title: t('hud.wind.title') }, dial, h('span', { class: 'windtext' }, windText, nextText))

  // the quadrant: a gunner's protractor showing barrel angle, with the power as the length of the barrel line
  const quad = svg('svg', { viewBox: '0 0 130 78', class: 'quadrant', 'aria-hidden': 'true' })
  quad.append(svg('path', { d: 'M10 70 A60 60 0 0 1 70 10', fill: 'none', stroke: 'currentColor', 'stroke-opacity': 0.35, 'stroke-width': 1.5 }))
  for (let a = 0; a <= 90; a += 15) {
    const r = (a * Math.PI) / 180
    quad.append(svg('line', { x1: 70 - Math.cos(r) * 60, y1: 70 - Math.sin(r) * 60, x2: 70 - Math.cos(r) * 54, y2: 70 - Math.sin(r) * 54, stroke: 'currentColor', 'stroke-opacity': 0.5 }))
  }
  quad.append(svg('line', { x1: 6, y1: 70, x2: 124, y2: 70, stroke: 'currentColor', 'stroke-opacity': 0.35 }))
  const barrel = svg('line', { x1: 70, y1: 70, x2: 70, y2: 10, stroke: 'var(--amber)', 'stroke-width': 4, 'stroke-linecap': 'round' })
  const ghost = svg('line', { x1: 70, y1: 70, x2: 70, y2: 10, stroke: 'currentColor', 'stroke-opacity': 0.25, 'stroke-width': 4, 'stroke-linecap': 'round' })
  quad.append(ghost, barrel, svg('circle', { cx: 70, cy: 70, r: 5, fill: 'var(--amber)' }))

  const controls: { input: HTMLInputElement; out: HTMLElement; read: () => number; fmt: (n: number) => string }[] = []
  const control = (label: string, min: number, max: number, step: number, read: () => number, write: (n: number) => void, fmt: (n: number) => string, keys: string) => {
    const input = h('input', { type: 'range', min, max, step, 'aria-label': label, oninput: () => write(Number(input.value)) })
    const out = h('output', null)
    const nudge = (d: number) => h('button', { type: 'button', class: 'nudge', 'aria-label': t(d < 0 ? 'hud.nudge.down' : 'hud.nudge.up', { label }), onclick: () => write(read() + d) }, d < 0 ? '−' : '+')
    controls.push({ input, out, read, fmt })
    return h('div', { class: 'ctl', title: keys }, h('span', { class: 'name' }, label), nudge(-step), input, nudge(step), out)
  }
  const headingDeg = () => (Math.round(game.aim.heading * DEG) + 360) % 360
  const gunner = h('div', { class: 'gunner' },
    quad,
    control(t('hud.heading'), 0, 359, 1, headingDeg, n => game.setAim({ heading: (((n % 360) + 360) % 360) / DEG }), n => `${n}°`, t('hud.keys.heading')),
    control(t('hud.elevation'), ELEV_MIN, ELEV_MAX, 1, () => Math.round(game.aim.elevation), n => game.setAim({ elevation: n }), n => `${n}°`, t('hud.keys.elevation')),
    control(t('hud.power'), POWER_MIN, POWER_MAX, 1, () => Math.round(game.aim.power), n => game.setAim({ power: n }), n => String(n), t('hud.keys.power')),
  )

  /** a button that acts once on press and keeps acting while held */
  const hold = (act: () => void) => {
    let timer = 0
    const stop = () => { clearInterval(timer); timer = 0 }
    return {
      onpointerdown: (e: PointerEvent) => { if (e.button !== 0) return; act(); stop(); timer = window.setInterval(act, 150) },
      onpointerup: stop, onpointerleave: stop, onpointercancel: stop,
      onkeydown: (e: KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) act() },
    }
  }
  const weapons = h('div', { class: 'weapons', role: 'group', 'aria-label': t('hud.shell') })
  const aboutText = h('p', null), aboutShot = picture('shell', 'slug', 'shot')
  const about = h('div', { class: 'about' }, aboutShot, aboutText)
  const fuel = h('span', { class: 'fuel' })
  const kit = h('ul', { class: 'kit', 'aria-label': t('hud.yourTank') })
  const back = h('button', { type: 'button', class: 'quiet', title: t('hud.back.key'), ...hold(() => game.drive(-1)) }, t('hud.back'))
  const fwd = h('button', { type: 'button', class: 'quiet', title: t('hud.forward.key'), ...hold(() => game.drive(1)) }, t('hud.forward'))
  const drive = h('div', { class: 'drive' }, back, fuel, fwd)
  const fire = h('button', { type: 'button', class: 'fire', title: t('hud.fire.key'), onclick: () => game.fire() }, t('hud.fire'))
  const gear = h('div', { class: 'gear', role: 'group', 'aria-label': t('hud.gear') })
  const rack = h('div', { class: 'rack' }, kit, weapons, about, gear, drive, fire)

  const toasts = h('div', { class: 'toasts', 'aria-live': 'polite' })
  const mute: HTMLButtonElement = h('button', {
    type: 'button', class: 'quiet',
    onclick: () => { audio.setMuted(!audio.isMuted()); mute.textContent = t(audio.isMuted() ? 'hud.sound.off' : 'hud.sound.on') },
  }, t(audio.isMuted() ? 'hud.sound.off' : 'hud.sound.on'))
  const tune: HTMLButtonElement = h('button', {
    type: 'button', class: 'quiet',
    onclick: () => { audio.setMusicOn(!audio.isMusicOn()); tune.textContent = t(audio.isMusicOn() ? 'hud.music.on' : 'hud.music.off') },
  }, t(audio.isMusicOn() ? 'hud.music.on' : 'hud.music.off'))
  const camText = () => t(shotCam.on() ? 'help.shotcam.on' : 'help.shotcam.off')
  const cam: HTMLButtonElement = h('button', {
    type: 'button', class: 'quiet', 'aria-pressed': String(shotCam.on()),
    onclick: () => { shotCam.set(!shotCam.on()); cam.textContent = camText(); cam.setAttribute('aria-pressed', String(shotCam.on())) },
  }, camText())
  const filmText = () => t(grain.on() ? 'help.shotcam.on' : 'help.shotcam.off')
  const film: HTMLButtonElement = h('button', {
    type: 'button', class: 'quiet', 'aria-pressed': String(grain.on()),
    onclick: () => { grain.set(!grain.on()); film.textContent = filmText(); film.setAttribute('aria-pressed', String(grain.on())) },
  }, filmText())
  const KEYS: [string, string][] = ([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const).map(n => [t(`help.key.${n}`), t(`help.what.${n}`)])
  const help = h('div', { class: 'help', hidden: true, role: 'dialog', 'aria-label': t('help.title') },
    // on a touch screen there is no Escape key: the panel needs a way out of its own
    h('button', { type: 'button', class: 'quiet close', onclick: () => { help.hidden = true } }, t('help.close')),
    h('h3', null, t('help.title')),
    h('dl', null, KEYS.flatMap(([k, what]) => [h('dt', null, k), h('dd', null, what)])),
    h('h3', null, t('help.settings')),
    h('label', { class: 'setting' }, t('help.volume'),
      h('input', { type: 'range', min: '0', max: '100', value: String(Math.round(audio.getVolume() * 100)), oninput: (e: Event) => audio.setVolume(Number((e.target as HTMLInputElement).value) / 100) })),
    h('label', { class: 'setting' }, t('help.graphics'),
      h('select', { onchange: (e: Event) => { localStorage.setItem('shellfall.quality', (e.target as HTMLSelectElement).value); location.reload() } },
        (['auto', 'high', 'normal', 'low'] as const).map(val => h('option', { value: val, selected: (localStorage.getItem('shellfall.quality') ?? 'auto') === val }, t(`help.graphics.${val}`))))),
    h('p', { class: 'small' }, t('help.graphics.note')),
    h('div', { class: 'setting' }, h('span', null, t('help.shotcam')), cam),
    h('p', { class: 'small' }, t('help.shotcam.note')),
    h('div', { class: 'setting' }, h('span', null, t('help.film')), film),
    h('p', { class: 'small' }, t('help.film.note')),
    h('p', null, t('help.note')),
  )
  const toggleHelp = () => { help.hidden = !help.hidden }
  window.addEventListener('keydown', e => {
    const t = e.target as HTMLElement | null
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && (t as HTMLInputElement).type !== 'range') return
    if (e.key === 'h' || e.key === 'H' || e.key === '?') toggleHelp()
    else if (e.key === 'Escape') help.hidden = true
  })
  const corner = h('div', { class: 'corner' }, h('button', { type: 'button', class: 'quiet', title: t('hud.keys.key'), onclick: toggleHelp }, t('hud.keys')), mute, tune, h('button', { type: 'button', class: 'quiet', onclick: async () => { if (await confirmBox(t('hud.leave.confirm'), t('hud.leave'), { cancel: t('dialog.stay'), danger: true })) leave() } }, t('hud.leave')))

  // a few pointers on a player's first turn ever, one at a time
  // each step waits for the player to do the thing; reading the wind is the one they tick off themselves
  const owned = (): number => { const me = store.me(); return me ? Object.values(me.ammo).reduce((a, n) => a + (Number.isFinite(n) ? n : 0), 0) + Object.values(me.items).reduce((a, n) => a + n, 0) + Object.values(me.upgrades ?? {}).reduce((a, n) => a + (n ?? 0), 0) : 0 }
  let fired = 0, seenShots = 0
  const snap = (): Snap => ({ heading: headingDeg(), elevation: game.aim.elevation, power: game.aim.power, fired, bought: owned(), weapon: game.aim.weapon, phase: store.view?.phase })
  window.addEventListener('shellfall:tutorial', () => coach.restart())
  const tipText = h('p', null, '')
  const tipCount = h('span', null, '')
  const endTips = () => { coach.skip(); coachEl.hidden = true }
  const coachEl = h('div', { class: 'coach', hidden: true, role: 'status' }, tipText,
    h('div', null, tipCount,
      h('span', null, h('button', { type: 'button', class: 'link', onclick: endTips }, t('tip.skip')), ' ',
        h('button', { type: 'button', class: 'quiet', onclick: () => { coach.next(snap()); hud.update() } }, t('tip.next')))))

  const watchNote = h('p', { class: 'watch-note', hidden: true }, t('hud.watchNote'))
  // for those watching: call the round's winner before the first shot, for points that buy nothing
  const picks = h('div', { class: 'picks', hidden: true })
  let picksKey = ''
  let myCall: { round: number; target: string } | null = null
  const el = h('div', { class: 'hud' }, watchNote, picks, h('div', { class: 'topbar' }, strip, banner, h('div', { class: 'topright' }, wind, corner)), h('div', { class: 'deck' }, gunner, rack), help, coachEl)
  let weaponKey = ''
  let lastSecond = -1

  const hud: Hud = {
    el, toasts,
    toast(text) {
      const t = h('p', null, text)
      toasts.append(t)
      while (toasts.childElementCount > 3) toasts.firstElementChild!.remove()
      setTimeout(() => t.remove(), 2800)
    },
    update() {
      const v = store.view
      if (!v) return
      const me = store.me(), tank = store.myTank()
      const can = game.canAct()
      // someone with no tank in this match is here to watch
      const watching = !store.me()
      el.classList.toggle('watching', watching)
      watchNote.hidden = !watching
      picks.hidden = !watching
      if (watching) {
        const alive = v.tanks.filter(k => k.alive && !k.decoy && !k.target && store.player(k.id))
        // my call comes in a message meant for me alone; later messages to everyone do not carry it, so it is remembered for the round
        if (v.picked) myCall = { round: v.round, target: v.picked }
        const called = myCall?.round === v.round ? myCall.target : undefined
        const key = JSON.stringify([v.round, v.pickOpen, called, alive.map(k => k.id), v.watchers])
        if (key !== picksKey) {
          picksKey = key
          const mine = called ? store.player(called)?.name : null
          picks.replaceChildren(
            mine ? h('p', null, t('picks.mine', { name: nm(mine) }))
              : v.pickOpen ? h('div', null, h('p', null, t('picks.ask')), h('div', { class: 'row' }, alive.map(k => h('button', { type: 'button', class: 'quiet', onclick: () => pick(k.id) }, h('bdi', null, store.player(k.id)!.name)))))
              : h('p', null, t('picks.closed')),
            v.watchers?.length ? h('ol', null, v.watchers.slice(0, 5).map(w => h('li', null, h('bdi', null, w.name), ' ', t('picks.points', { n: w.points })))) : '',
          )
        }
      }

      // in a team match the two sides' totals lead the list
      const totals = v.config.teams ? ([0, 1] as const).map(side =>
        h('li', { class: 'team-total' }, h('span', { class: 'who' }, h('span', { class: `side side${side}` }, td(`team.${side}`))),
          h('span', { class: 'pts' }, t('hud.pts', { n: v.players.filter(p => p.team === side).reduce((sum, p) => sum + p.score, 0) })))) : []
      strip.replaceChildren(...totals, ...v.order.map(id => {
        const p = store.player(id), unit = v.tanks.find(k => k.id === id)
        if (!p || !unit) return ''
        return h('li', { class: [id === v.turn ? 'now' : '', unit.alive ? '' : 'dead', p.connected || p.bot ? '' : 'away'].join(' '), title: t('hud.lookAt', { name: nm(p.name) }), onclick: () => game.lookAt(id) },
          h('span', { class: 'who' }, h('span', { class: 'dot', style: `background:${css(p.color)}` }), h('bdi', null, p.name), id === store.you ? h('span', { class: 'you' }, t('hud.you')) : '',
            v.config.teams && p.team !== undefined ? h('span', { class: `side side${p.team}`, title: td(`team.${p.team}`) }, td(`team.${p.team}.short`)) : null),
          h('span', { class: 'bar' }, h('i', { style: `width:${unit.alive ? Math.min(100, (unit.hp * 100) / (unit.max ?? 100)) : 0}%;background:${css(p.color)}` })),
          h('span', { class: 'pts' }, unit.alive ? t('hud.pts', { n: p.score }) : t('hud.out')),
        )
      }))

      const turnName = nm(v.turn ? store.player(v.turn)?.name ?? '' : '')
      bannerText.textContent =
        v.phase === 'resolving' || game.busy() ? t('banner.air')
        : v.turn === store.you ? (can ? (v.config.mode === 'range' ? t('banner.range', { shots: Math.max(0, RANGE_SHOTS - (v.rangeShots ?? 0)), targets: v.tanks.filter(k => k.target && k.alive).length }) : t('banner.yours')) : t('banner.firing'))
        : tank && !tank.alive ? t('banner.out', { name: turnName })
        : !me ? t('banner.watching', { name: turnName })
        : t('banner.aiming', { name: turnName })
      // a turn that starts while the player is in another tab should be noticed
      document.title = v.turn === store.you && v.phase === 'playing' ? t('title.yourTurn') : 'Shellfall'
      banner.classList.toggle('mine', v.turn === store.you && v.phase === 'playing' && !game.busy())

      el.classList.toggle('idle', !can)
      // my tank counts its own shots each round: every rise in that count is a shot of mine
      const shots = v.tanks.find(k => k.id === store.you)?.shots ?? 0
      if (shots > seenShots) fired += shots - seenShots
      seenShots = shots
      if (v.tanks.some(k => k.id === store.you)) coach.see(snap())
      // the steps about the shop are held over in a match that has none
      const step = coach.step(), shopless = v.config.mode === 'range' || v.config.mode === 'bare'
      coachEl.hidden = !(can && step && !(shopless && needsShop(step)))
      if (!coachEl.hidden && step) { tipText.textContent = t(`tip.${step}`); tipCount.textContent = t('tip.count', coach.count()) }
      for (const c of controls) {
        c.input.disabled = !can
        const n = c.read()
        if (document.activeElement !== c.input) c.input.value = String(n)
        c.out.textContent = c.fmt(n)
      }
      const a = (game.aim.elevation * Math.PI) / 180, len = 18 + (game.aim.power / 100) * 42
      barrel.setAttribute('x2', String(70 - Math.cos(a) * len)); barrel.setAttribute('y2', String(70 - Math.sin(a) * len))
      ghost.setAttribute('x2', String(70 - Math.cos(a) * 60)); ghost.setAttribute('y2', String(70 - Math.sin(a) * 60))
      gunner.querySelectorAll<HTMLButtonElement>('.nudge').forEach(b => { b.disabled = !can })

      const owned = me ? WEAPON_IDS.filter(id => me.ammo[id] > 0) : []
      const key = owned.map(id => `${id}${me!.ammo[id]}`).join() + game.aim.weapon + can
      if (key !== weaponKey) {
        weaponKey = key
        weapons.replaceChildren(...owned.map(id => h('button', {
          type: 'button', class: id === game.aim.weapon ? 'on' : '', disabled: !can, 'aria-pressed': String(id === game.aim.weapon),
          onclick: () => game.setAim({ weapon: id as WeaponId }),
        }, picture('shell', id, 'thumb'), h('span', null, t(`weapon.${id}.name`)), h('small', null, id === 'slug' ? t('hud.noLimit') : t('hud.left', { n: me!.ammo[id] })))))
      }
      aboutText.textContent = game.picking ? t('hud.picking') : t(`weapon.${game.aim.weapon}.desc`)
      const shown = art('shell', game.aim.weapon)
      if (aboutShot.getAttribute('src') !== shown) aboutShot.src = shown
      const held = me ? GEAR.filter(id => (me.items[id] ?? 0) > 0) : []
      gear.hidden = held.length === 0
      gear.replaceChildren(...held.map(id => h('button', {
        type: 'button', class: 'quiet' + (game.picking === id ? ' on' : ''), disabled: !can, title: t(`item.${id}.desc`), onclick: () => game.useGear(id),
      }, picture('gear', id, 'thumb'), t(`item.${id}.name`), h('small', null, ` ${me!.items[id]}`))))
      if (me && tank) {
        const chip = (label: string, value: string, on: boolean) => h('li', { class: on ? '' : 'none' }, h('span', null, label), h('b', null, value))
        kit.replaceChildren(
          chip(t('kit.hull'), String(Math.max(0, Math.round(tank.hp))), tank.hp > 30),
          chip(t('kit.shield'), String(Math.round(tank.shield)), tank.shield > 0),
          chip(t('kit.chutes'), String(tank.chutes), tank.chutes > 0),
          chip(t('kit.repair'), String(me.items.repair), me.items.repair > 0),
          chip(t('kit.cash'), `$${me.money}`, true),
          ...UPGRADE_IDS.filter(id => (me.upgrades?.[id] ?? 0) > 0).map(id => chip(t(`upgrade.${id}.name`), String(me.upgrades![id]), true)),
        )
      }
      const f = tank ? Math.floor(tank.fuel) : 0
      fuel.textContent = f > 0 ? t('hud.fuel', { n: f }) : t('hud.noFuel')
      back.disabled = fwd.disabled = !can || f < 2
      fire.disabled = !can
      rack.hidden = gunner.hidden = !me || !tank
      hud.tick()
    },
    tick() {
      const v = store.view
      if (!v) return
      const s = store.secondsLeft()
      clock.textContent = v.phase === 'playing' && !game.busy() ? t('unit.secs', { n: s }) : ''
      clock.classList.toggle('low', s <= 5)
      if (v.phase === 'playing' && v.turn === store.you && s !== lastSecond && s <= 5 && s > 0) audio.tick()
      lastSecond = s
      const force = Math.hypot(v.wind.x, v.wind.z)
      const rel = Math.atan2(v.wind.z, v.wind.x) - (game.yaw() + Math.PI)
      arrow.setAttribute('transform', `rotate(${rel * DEG}) scale(${0.45 + 0.55 * (force / WIND_MAX)})`)
      arrow.setAttribute('opacity', force < 0.3 ? '0.25' : '1')
      windText.textContent = force < 0.3 ? t('wind.calm') : t('wind.now', { n: force.toFixed(1) })
      // what is coming: strength, and which way it swings as you look at it
      const nw = v.nextWind
      if (nw) {
        const nf = Math.hypot(nw.x, nw.z)
        const swing = Math.atan2(Math.sin(Math.atan2(nw.z, nw.x) - Math.atan2(v.wind.z, v.wind.x)), Math.cos(Math.atan2(nw.z, nw.x) - Math.atan2(v.wind.z, v.wind.x)))
        const turn = force < 0.3 || nf < 0.3 || Math.abs(swing) < 0.12 ? 'wind.then' : swing > 0 ? 'wind.then.right' : 'wind.then.left'
        nextText.textContent = nf < 0.3 ? t('wind.then.calm') : t(turn, { n: nf.toFixed(1) })
      } else nextText.textContent = ''
    },
  }
  return hud
}
