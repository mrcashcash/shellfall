/** Which key does what. Keys are named by where they sit on the keyboard (KeyboardEvent.code), so a binding survives a change of layout. */
export const ACTIONS = ['fire', 'left', 'right', 'up', 'down', 'powerUp', 'powerDown', 'prevShell', 'nextShell', 'driveBack', 'driveForward', 'chat'] as const
export type Action = (typeof ACTIONS)[number]
/** What a player changed; an action that is not here keeps its default. */
export type Keys = Partial<Record<Action, string>>

export const DEFAULT_KEYS: Record<Action, string> = {
  fire: 'Space', left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown',
  powerUp: 'KeyW', powerDown: 'KeyS', prevShell: 'KeyQ', nextShell: 'KeyE', driveBack: 'KeyA', driveForward: 'KeyD', chat: 'KeyT',
}
/** A second key for power, as the game always had. It gives way as soon as a player binds it to something. */
const SPARE: Record<string, Action> = { PageUp: 'powerUp', PageDown: 'powerDown' }

/** Keys that cannot be given away: the way out of a panel, moving between buttons, pressing a button, the browser's and the system's own, Shift (fine steps) and H (this help). */
const KEPT = new Set(['Escape', 'Tab', 'Enter', 'NumpadEnter', 'KeyH', 'CapsLock', 'NumLock', 'ScrollLock', 'ContextMenu', 'PrintScreen', 'Pause', 'Unidentified'])
export function canBind(code: string): boolean {
  return !!code && code.length <= 24 && !KEPT.has(code) && !/^(F\d+|Meta|OS|Control|Alt|Shift|Browser|Launch|Audio|Media)/.test(code)
}

export const bindingFor = (action: Action, saved: Keys): string => saved[action] ?? DEFAULT_KEYS[action]

export function actionFor(code: string, saved: Keys): Action | null {
  return ACTIONS.find(a => bindingFor(a, saved) === code) ?? SPARE[code] ?? null
}

export type Bound = { ok: true; keys: Keys } | { ok: false; clash?: Action }

/** Gives an action a key. A key that cannot be used is refused; so is one another action has, and then `clash` names that action. */
export function setBinding(saved: Keys, action: Action, code: string): Bound {
  if (!canBind(code)) return { ok: false }
  const clash = ACTIONS.find(a => a !== action && bindingFor(a, saved) === code)
  if (clash) return { ok: false, clash }
  const keys = { ...saved }
  // only a change is kept, so a later change to the defaults still reaches this player
  if (code === DEFAULT_KEYS[action]) delete keys[action]
  else keys[action] = code
  return { ok: true, keys }
}

/** Saved keys as they come back from storage: anything unusable is dropped, and a set where two actions share a key is thrown away whole. */
export function cleanKeys(raw: unknown): Keys {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const keys: Keys = {}
  for (const a of ACTIONS) {
    const code = (raw as Record<string, unknown>)[a]
    if (typeof code === 'string' && canBind(code) && code !== DEFAULT_KEYS[a]) keys[a] = code
  }
  return new Set(ACTIONS.map(a => bindingFor(a, keys))).size === ACTIONS.length ? keys : {}
}

const ARROWS: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }
/** A short name for a key, to show on a button. */
export function keyLabel(code: string): string {
  if (ARROWS[code]) return ARROWS[code]
  const m = /^(Key|Digit|Numpad)(.+)$/.exec(code)
  if (m) return m[1] === 'Numpad' ? `Num ${m[2]}` : m[2]
  // PageUp reads better as Page up
  return code.replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`)
}
