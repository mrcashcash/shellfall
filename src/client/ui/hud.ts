import { ELEV_MAX, ELEV_MIN, POWER_MAX, POWER_MIN, WIND_MAX } from '../../shared/constants'
import { GEAR, TEAM_NAMES } from '../../shared/match'
import type { WeaponId } from '../../shared/types'
import { ITEMS } from '../../shared/weapons'
import { WEAPONS, WEAPON_IDS } from '../../shared/weapons'
import { audio } from '../audio'
import { css, h } from '../dom'
import type { Game } from '../game'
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
export function createHud(game: Game, leave: () => void): Hud {
  const strip = h('ul', { class: 'strip' })
  const bannerText = h('span', null)
  const clock = h('span', { class: 'clock' })
  const banner = h('div', { class: 'banner', 'aria-live': 'polite' }, bannerText, clock)

  const arrow = svg('g', {})
  arrow.append(svg('path', { d: 'M0 -22 L9 -6 L3 -6 L3 22 L-3 22 L-3 -6 L-9 -6 Z', fill: 'currentColor' }))
  const dial = svg('svg', { viewBox: '-30 -30 60 60', width: 56, height: 56, 'aria-hidden': 'true' })
  dial.append(svg('circle', { r: 27, fill: 'none', stroke: 'currentColor', 'stroke-opacity': 0.3, 'stroke-width': 1.5 }), arrow)
  const windText = h('span', null)
  const nextText = h('small', { title: 'The wind the next turn will be played in' })
  const wind = h('div', { class: 'wind', title: 'Wind, as seen from where you are looking' }, dial, h('span', { class: 'windtext' }, windText, nextText))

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
    const nudge = (d: number) => h('button', { type: 'button', class: 'nudge', 'aria-label': `${label} ${d < 0 ? 'down' : 'up'}`, onclick: () => write(read() + d) }, d < 0 ? '−' : '+')
    controls.push({ input, out, read, fmt })
    return h('div', { class: 'ctl', title: keys }, h('span', { class: 'name' }, label), nudge(-step), input, nudge(step), out)
  }
  const headingDeg = () => (Math.round(game.aim.heading * DEG) + 360) % 360
  const gunner = h('div', { class: 'gunner' },
    quad,
    control('Heading', 0, 359, 1, headingDeg, n => game.setAim({ heading: (((n % 360) + 360) % 360) / DEG }), n => `${n}°`, 'Left and right arrow keys'),
    control('Elevation', ELEV_MIN, ELEV_MAX, 1, () => Math.round(game.aim.elevation), n => game.setAim({ elevation: n }), n => `${n}°`, 'Up and down arrow keys'),
    control('Power', POWER_MIN, POWER_MAX, 1, () => Math.round(game.aim.power), n => game.setAim({ power: n }), n => String(n), 'W and S keys'),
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
  const weapons = h('div', { class: 'weapons', role: 'group', 'aria-label': 'Shell' })
  const about = h('p', { class: 'about' })
  const fuel = h('span', { class: 'fuel' })
  const kit = h('ul', { class: 'kit', 'aria-label': 'Your tank' })
  const back = h('button', { type: 'button', class: 'quiet', title: 'A key', ...hold(() => game.drive(-1)) }, 'Back')
  const fwd = h('button', { type: 'button', class: 'quiet', title: 'D key', ...hold(() => game.drive(1)) }, 'Forward')
  const drive = h('div', { class: 'drive' }, back, fuel, fwd)
  const fire = h('button', { type: 'button', class: 'fire', title: 'Space bar', onclick: () => game.fire() }, 'Fire')
  const gear = h('div', { class: 'gear', role: 'group', 'aria-label': 'Gear' })
  const rack = h('div', { class: 'rack' }, kit, weapons, about, gear, drive, fire)

  const toasts = h('div', { class: 'toasts', 'aria-live': 'polite' })
  const mute: HTMLButtonElement = h('button', {
    type: 'button', class: 'quiet',
    onclick: () => { audio.setMuted(!audio.isMuted()); mute.textContent = audio.isMuted() ? 'Sound off' : 'Sound on' },
  }, audio.isMuted() ? 'Sound off' : 'Sound on')
  const tune: HTMLButtonElement = h('button', {
    type: 'button', class: 'quiet',
    onclick: () => { audio.setMusicOn(!audio.isMusicOn()); tune.textContent = audio.isMusicOn() ? 'Music on' : 'Music off' },
  }, audio.isMusicOn() ? 'Music on' : 'Music off')
  const KEYS: [string, string][] = [
    ['Left / Right', 'Turn the turret'], ['Up / Down', 'Raise or lower the barrel'], ['W / S', 'More or less power'],
    ['Shift', 'Hold for fine steps'], ['Q / E', 'Previous or next shell'], ['A / D', 'Drive back or forward (uses fuel)'],
    ['Space', 'Fire'], ['Drag', 'Look around; on your turn the turret follows'], ['Scroll', 'Zoom'], ['H', 'Show or hide this list'],
  ]
  const help = h('div', { class: 'help', hidden: true, role: 'dialog', 'aria-label': 'Controls' },
    h('h3', null, 'Controls'),
    h('dl', null, KEYS.flatMap(([k, what]) => [h('dt', null, k), h('dd', null, what)])),
    h('h3', null, 'Settings'),
    h('label', { class: 'setting' }, 'Volume',
      h('input', { type: 'range', min: '0', max: '100', value: String(Math.round(audio.getVolume() * 100)), oninput: (e: Event) => audio.setVolume(Number((e.target as HTMLInputElement).value) / 100) })),
    h('label', { class: 'setting' }, 'Graphics',
      h('select', { onchange: (e: Event) => { localStorage.setItem('shellfall.quality', (e.target as HTMLSelectElement).value); location.reload() } },
        ([['auto', 'Automatic'], ['high', 'Full detail'], ['low', 'Faster']] as const).map(([val, text]) => h('option', { value: val, selected: (localStorage.getItem('shellfall.quality') ?? 'auto') === val }, text)))),
    h('p', { class: 'small' }, 'Changing graphics reloads the page; you keep your seat.'),
    h('p', null, 'The dotted white arc is your last shot. Land a shell on a glowing crate to take what is inside.'),
  )
  const toggleHelp = () => { help.hidden = !help.hidden }
  window.addEventListener('keydown', e => {
    const t = e.target as HTMLElement | null
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && (t as HTMLInputElement).type !== 'range') return
    if (e.key === 'h' || e.key === 'H' || e.key === '?') toggleHelp()
    else if (e.key === 'Escape') help.hidden = true
  })
  const corner = h('div', { class: 'corner' }, h('button', { type: 'button', class: 'quiet', title: 'H key', onclick: toggleHelp }, 'Keys'), mute, tune, h('button', { type: 'button', class: 'quiet', onclick: leave }, 'Leave'))

  // a few pointers on a player's first turn ever, one at a time
  const TIPS = [
    'Your turn. Drag the view to turn the turret, or use the Heading slider at the bottom left.',
    'Elevation sets how high the barrel points; Power sets how far the shell flies. The dotted line shows where the barrel is pointing, not where the shell lands.',
    'Watch the wind at the top right. It pushes every shell, and it changes each turn.',
    'Press Fire, see where it lands, then adjust. Hits earn money for better shells in the shop between rounds.',
  ]
  let tip = localStorage.getItem('shellfall.coached') ? TIPS.length : 0
  const tipText = h('p', null, '')
  const tipCount = h('span', null, '')
  const endTips = () => { tip = TIPS.length; localStorage.setItem('shellfall.coached', '1'); coach.hidden = true }
  const coach = h('div', { class: 'coach', hidden: true, role: 'status' }, tipText,
    h('div', null, tipCount,
      h('span', null, h('button', { type: 'button', class: 'link', onclick: endTips }, 'Skip'), ' ',
        h('button', { type: 'button', class: 'quiet', onclick: () => { tip++; if (tip >= TIPS.length) endTips(); else hud.update() } }, 'Next'))))

  const el = h('div', { class: 'hud' }, h('div', { class: 'topbar' }, strip, banner, h('div', { class: 'topright' }, wind, corner)), h('div', { class: 'deck' }, gunner, rack), help, coach)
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

      strip.replaceChildren(...v.order.map(id => {
        const p = store.player(id), t = v.tanks.find(k => k.id === id)
        if (!p || !t) return ''
        return h('li', { class: [id === v.turn ? 'now' : '', t.alive ? '' : 'dead', p.connected || p.bot ? '' : 'away'].join(' ') },
          h('span', { class: 'who' }, h('span', { class: 'dot', style: `background:${css(p.color)}` }), p.name, id === store.you ? ' (you)' : '',
            v.config.teams && p.team !== undefined ? h('span', { class: `side side${p.team}`, title: TEAM_NAMES[p.team] }, TEAM_NAMES[p.team][0]) : null),
          h('span', { class: 'bar' }, h('i', { style: `width:${t.alive ? Math.min(100, (t.hp * 100) / (t.max ?? 100)) : 0}%;background:${css(p.color)}` })),
          h('span', { class: 'pts' }, t.alive ? `${p.score} pts` : 'out'),
        )
      }))

      const turnName = v.turn ? store.player(v.turn)?.name ?? '' : ''
      bannerText.textContent =
        v.phase === 'resolving' || game.busy() ? 'Shot in the air'
        : v.turn === store.you ? (can ? 'Your turn' : 'Firing')
        : tank && !tank.alive ? `You are out this round. ${turnName} is aiming`
        : !me ? `Watching. ${turnName} is aiming`
        : `${turnName} is aiming`
      // a turn that starts while the player is in another tab should be noticed
      document.title = v.turn === store.you && v.phase === 'playing' ? 'Your turn | Shellfall' : 'Shellfall'
      banner.classList.toggle('mine', v.turn === store.you && v.phase === 'playing' && !game.busy())

      el.classList.toggle('idle', !can)
      coach.hidden = !(can && tip < TIPS.length)
      if (!coach.hidden) { tipText.textContent = TIPS[tip]; tipCount.textContent = `Tip ${tip + 1} of ${TIPS.length}` }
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
        }, WEAPONS[id].name, h('small', null, id === 'slug' ? 'no limit' : `${me!.ammo[id]} left`))))
      }
      about.textContent = game.picking ? 'Click the ground to choose the spot. Esc cancels.' : WEAPONS[game.aim.weapon].desc
      const held = me ? GEAR.filter(id => (me.items[id] ?? 0) > 0) : []
      gear.hidden = held.length === 0
      gear.replaceChildren(...held.map(id => h('button', {
        type: 'button', class: 'quiet' + (game.picking === id ? ' on' : ''), disabled: !can, title: ITEMS[id].desc, onclick: () => game.useGear(id),
      }, ITEMS[id].name, h('small', null, ` ${me!.items[id]}`))))
      if (me && tank) {
        const chip = (label: string, value: string, on: boolean) => h('li', { class: on ? '' : 'none' }, h('span', null, label), h('b', null, value))
        kit.replaceChildren(
          chip('Hull', String(Math.max(0, Math.round(tank.hp))), tank.hp > 30),
          chip('Shield', String(Math.round(tank.shield)), tank.shield > 0),
          chip('Chutes', String(tank.chutes), tank.chutes > 0),
          chip('Repair', String(me.items.repair), me.items.repair > 0),
          chip('Cash', `$${me.money}`, true),
        )
      }
      const f = tank ? Math.floor(tank.fuel) : 0
      fuel.textContent = f > 0 ? `Fuel ${f}` : 'No fuel'
      back.disabled = fwd.disabled = !can || f < 2
      fire.disabled = !can
      rack.hidden = gunner.hidden = !me || !tank
      hud.tick()
    },
    tick() {
      const v = store.view
      if (!v) return
      const s = store.secondsLeft()
      clock.textContent = v.phase === 'playing' && !game.busy() ? `${s} s` : ''
      clock.classList.toggle('low', s <= 5)
      if (v.phase === 'playing' && v.turn === store.you && s !== lastSecond && s <= 5 && s > 0) audio.tick()
      lastSecond = s
      const force = Math.hypot(v.wind.x, v.wind.z)
      const rel = Math.atan2(v.wind.z, v.wind.x) - (game.yaw() + Math.PI)
      arrow.setAttribute('transform', `rotate(${rel * DEG}) scale(${0.45 + 0.55 * (force / WIND_MAX)})`)
      arrow.setAttribute('opacity', force < 0.3 ? '0.25' : '1')
      windText.textContent = force < 0.3 ? 'Calm' : `Wind ${force.toFixed(1)}`
      // what is coming: strength, and which way it swings as you look at it
      const nw = v.nextWind
      if (nw) {
        const nf = Math.hypot(nw.x, nw.z)
        const swing = Math.atan2(Math.sin(Math.atan2(nw.z, nw.x) - Math.atan2(v.wind.z, v.wind.x)), Math.cos(Math.atan2(nw.z, nw.x) - Math.atan2(v.wind.z, v.wind.x)))
        const turn = force < 0.3 || nf < 0.3 || Math.abs(swing) < 0.12 ? '' : swing > 0 ? ', veering right' : ', veering left'
        nextText.textContent = nf < 0.3 ? 'then calm' : `then ${nf.toFixed(1)}${turn}`
      } else nextText.textContent = ''
    },
  }
  return hud
}
