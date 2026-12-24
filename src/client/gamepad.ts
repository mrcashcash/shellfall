import type { Action } from '../shared/keymap'

/** The part of a Gamepad that is read: the standard layout, as browsers report an Xbox or PlayStation pad. */
export interface PadState { axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] }
/** What was down on the last look, and since when: a direction by its action, a button by its action. */
export type PadMemo = Partial<Record<Action, number>>
export interface PadRead {
  /** done once, on the press: one step of aim, a shot, a change of shell */
  taps: Action[]
  /** -1, 0 or 1 for each reading that is being held past the first step */
  turn: number; tilt: number; push: number
  memo: PadMemo
}

/** a stick has to leave the middle by this much before it counts */
export const DEAD_ZONE = 0.25
/** as with a held key: one step on the press, then smooth change after this long */
export const PAD_HOLD_MS = 220

/**
 * What a pad is asking for right now. Left stick or d-pad aims, triggers or right stick set the power,
 * A fires and the bumpers change shell. Nothing here touches the game, so it can be tested.
 */
export function padActions(pad: PadState, memo: PadMemo, now: number): PadRead {
  const axis = (i: number) => pad.axes[i] ?? 0
  const btn = (i: number) => !!pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > DEAD_ZONE)
  const down: Partial<Record<Action, boolean>> = {
    left: axis(0) < -DEAD_ZONE || btn(14), right: axis(0) > DEAD_ZONE || btn(15),
    up: axis(1) < -DEAD_ZONE || btn(12), down: axis(1) > DEAD_ZONE || btn(13),
    powerUp: btn(7) || axis(3) < -DEAD_ZONE, powerDown: btn(6) || axis(3) > DEAD_ZONE,
    fire: btn(0), prevShell: btn(4), nextShell: btn(5),
  }
  const next: PadMemo = {}, taps: Action[] = []
  for (const a of Object.keys(down) as Action[]) {
    if (!down[a]) continue
    next[a] = memo[a] ?? now
    if (memo[a] === undefined) taps.push(a)
  }
  const held = (a: Action) => (next[a] !== undefined && now - next[a]! > PAD_HOLD_MS ? 1 : 0)
  return { taps, turn: held('right') - held('left'), tilt: held('up') - held('down'), push: held('powerUp') - held('powerDown'), memo: next }
}

let count = 0, memo: PadMemo = {}, used: Gamepad | null = null
if (typeof window !== 'undefined') {
  window.addEventListener('gamepadconnected', () => { count++ })
  window.addEventListener('gamepaddisconnected', () => { count = Math.max(0, count - 1); memo = {}; used = null })
}

/** The pad the player last touched, if it is still plugged in: the one to rumble. */
export const activePad = (): Gamepad | null => (used?.connected ? used : null)

/** Read the pad once a frame. Costs nothing until a pad is plugged in. */
export function pollPad(now: number): PadRead | null {
  if (count === 0) return null
  const pad = navigator.getGamepads().find(p => p && p.connected) ?? null
  if (!pad) { memo = {}; return null }
  const read = padActions(pad, memo, now)
  memo = read.memo
  if (read.taps.length) used = pad
  return read
}
