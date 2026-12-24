import { actionFor, bindingFor, cleanKeys, keyLabel, setBinding, type Action, type Bound, type Keys } from '../shared/keymap'
import { WEAPON_IDS } from '../shared/weapons'
import type { Game } from './game'
import { pollPad } from './gamepad'
import { has, td } from './i18n'
import { store } from './store'

const STORE = 'shellfall.keys'
let saved: Keys = {}
try { saved = cleanKeys(JSON.parse(localStorage.getItem(STORE) ?? 'null')) } catch { /* the defaults then */ }
const keep = (keys: Keys) => {
  saved = keys
  try { Object.keys(keys).length ? localStorage.setItem(STORE, JSON.stringify(keys)) : localStorage.removeItem(STORE) } catch { /* it lasts for this visit only */ }
  window.dispatchEvent(new Event('shellfall:keys'))
}

/** The player's keys. Anything that shows a key listens for `shellfall:keys` on the window to hear of a change. */
export const keys = {
  /** the name of the key for an action, as shown on a button */
  label: (action: Action): string => { const code = bindingFor(action, saved); return has(`key.${code}`) ? td(`key.${code}`) : keyLabel(code) },
  set(action: Action, code: string): Bound { const r = setBinding(saved, action, code); if (r.ok) keep(r.keys); return r },
  reset(): void { keep({}) },
  /** true when this key press is the one that opens the chat */
  isChat: (e: KeyboardEvent): boolean => actionFor(e.code, saved) === 'chat',
}

/** While the settings wait for "Press a key", the next key goes there and nowhere else: not to the game, the chat or the help. */
let waiting: ((code: string) => void) | null = null
export function nextKey(then: ((code: string) => void) | null): void { waiting = then }
if (typeof window !== 'undefined') {
  // listened for from the moment this file loads, so it is ahead of every other key listener on the window
  window.addEventListener('keydown', e => {
    if (!waiting) return
    e.preventDefault()
    e.stopImmediatePropagation()
    const then = waiting
    waiting = null
    then(e.code)
  }, true)
}

/** Keyboard and gamepad aiming. Held keys change the aim smoothly; Shift makes it fine. */
export function createInput(game: Game): void {
  /** action -> when its key went down */
  const held = new Map<Action, number>()
  let shift = false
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
  /** one press of an action, from a key or a pad: a tap moves one step */
  const tap = (act: Action, step: number) => {
    const a = game.aim
    if (act === 'left') game.setAim({ heading: a.heading - (step * Math.PI) / 180 })
    else if (act === 'right') game.setAim({ heading: a.heading + (step * Math.PI) / 180 })
    else if (act === 'up') game.setAim({ elevation: a.elevation + step })
    else if (act === 'down') game.setAim({ elevation: a.elevation - step })
    else if (act === 'powerUp') game.setAim({ power: a.power + step })
    else if (act === 'powerDown') game.setAim({ power: a.power - step })
    else if (act === 'fire') game.fire()
    else if (act === 'prevShell') cycle(-1)
    else if (act === 'nextShell') cycle(1)
    else if (act === 'driveBack') game.drive(-1)
    else if (act === 'driveForward') game.drive(1)
  }

  window.addEventListener('keydown', e => {
    shift = e.shiftKey
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
    const act = actionFor(e.code, saved)
    // the chat key belongs to the chat
    if (!act || act === 'chat') return
    // arrows, Space and the page keys would otherwise scroll or press whatever has the focus
    if (!/^Key|^Digit/.test(e.code) && store.view?.phase === 'playing') e.preventDefault()
    if (!game.canAct()) return
    if (e.repeat) return
    held.set(act, performance.now())
    // holding the key takes over after a moment
    tap(act, e.shiftKey ? 0.2 : 1)
  })
  window.addEventListener('keyup', e => {
    shift = e.shiftKey
    const act = actionFor(e.code, saved)
    if (act) held.delete(act)
  })
  window.addEventListener('blur', () => { held.clear(); shift = false })
  // a key changed while held would never be let go of
  window.addEventListener('shellfall:keys', () => held.clear())

  let last = performance.now(), lastDrive = 0
  const loop = (now: number) => {
    requestAnimationFrame(loop)
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    // a pad is read only while one is plugged in
    const pad = pollPad(now)
    if ((held.size === 0 && !pad) || !game.canAct()) return
    if (pad) for (const act of pad.taps) tap(act, 1)
    // holding a drive key keeps the tank rolling
    const roll = (held.has('driveForward') ? 1 : 0) - (held.has('driveBack') ? 1 : 0)
    if (roll && now - lastDrive > 150 && now - (held.get(roll > 0 ? 'driveForward' : 'driveBack') ?? now) > HOLD_MS) { lastDrive = now; game.drive(roll) }
    const fine = shift ? 0.2 : 1
    const down = (k: Action) => (now - (held.get(k) ?? now) > HOLD_MS ? 1 : 0)
    const a = game.aim
    const turn = down('right') - down('left') + (pad?.turn ?? 0)
    const tilt = down('up') - down('down') + (pad?.tilt ?? 0)
    const push = down('powerUp') - down('powerDown') + (pad?.push ?? 0)
    if (turn) game.setAim({ heading: a.heading + Math.sign(turn) * 0.7 * fine * dt })
    if (tilt) game.setAim({ elevation: a.elevation + Math.sign(tilt) * 28 * fine * dt })
    if (push) game.setAim({ power: a.power + Math.sign(push) * 28 * fine * dt })
  }
  requestAnimationFrame(loop)
}
