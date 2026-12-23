import { WEAPON_IDS } from '../shared/weapons'
import type { Game } from './game'
import { store } from './store'

/** Keyboard aiming. Held keys change the aim smoothly; Shift makes it fine. */
export function createInput(game: Game): void {
  /** key -> when it went down */
  const held = new Map<string, number>()
  const HOLD_MS = 220
  const typing = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') && (t as HTMLInputElement).type !== 'range'
  }
  const cycle = (dir: number) => {
    const me = store.me()
    if (!me) return
    const owned = WEAPON_IDS.filter(id => me.ammo[id] > 0)
    const i = owned.indexOf(game.aim.weapon)
    game.setAim({ weapon: owned[(i + dir + owned.length) % owned.length] })
  }

  window.addEventListener('keydown', e => {
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'PageUp', 'PageDown'].includes(k) && store.view?.phase === 'playing') e.preventDefault()
    if (!game.canAct()) return
    if (e.repeat) return
    held.set(k, performance.now())
    // a tap moves one step; holding the key takes over after a moment
    const step = e.shiftKey ? 0.2 : 1, a = game.aim
    if (k === 'ArrowLeft') game.setAim({ heading: a.heading - (step * Math.PI) / 180 })
    else if (k === 'ArrowRight') game.setAim({ heading: a.heading + (step * Math.PI) / 180 })
    else if (k === 'ArrowUp') game.setAim({ elevation: a.elevation + step })
    else if (k === 'ArrowDown') game.setAim({ elevation: a.elevation - step })
    else if (k === 'w' || k === 'PageUp') game.setAim({ power: a.power + step })
    else if (k === 's' || k === 'PageDown') game.setAim({ power: a.power - step })
    if (k === ' ') game.fire()
    else if (k === 'q') cycle(-1)
    else if (k === 'e') cycle(1)
    else if (k === 'a') game.drive(-1)
    else if (k === 'd') game.drive(1)
  })
  window.addEventListener('keyup', e => {
    held.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key)
    held.delete(e.key)
  })
  window.addEventListener('blur', () => held.clear())

  let last = performance.now(), lastDrive = 0
  const loop = (now: number) => {
    requestAnimationFrame(loop)
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    if (held.size === 0 || !game.canAct()) return
    // holding A or D keeps the tank rolling
    const roll = (held.has('d') ? 1 : 0) - (held.has('a') ? 1 : 0)
    if (roll && now - lastDrive > 150 && now - (held.get(roll > 0 ? 'd' : 'a') ?? now) > HOLD_MS) { lastDrive = now; game.drive(roll) }
    const fine = held.has('Shift') ? 0.2 : 1
    const down = (k: string) => (now - (held.get(k) ?? now) > HOLD_MS ? 1 : 0)
    const a = game.aim
    const turn = down('ArrowRight') - down('ArrowLeft')
    const tilt = down('ArrowUp') - down('ArrowDown')
    const push = Math.max(down('w'), down('PageUp')) - Math.max(down('s'), down('PageDown'))
    if (turn) game.setAim({ heading: a.heading + turn * 0.7 * fine * dt })
    if (tilt) game.setAim({ elevation: a.elevation + tilt * 28 * fine * dt })
    if (push) game.setAim({ power: a.power + push * 28 * fine * dt })
  }
  requestAnimationFrame(loop)
}
