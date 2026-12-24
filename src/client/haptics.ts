import { activePad } from './gamepad'

export type Buzz = 'fire' | 'hit' | 'hurt' | 'win'

/** Milliseconds on, off, on... for a phone. Short: a nudge, not a massage. */
export function buzzPattern(kind: Buzz): number[] {
  switch (kind) {
    case 'fire': return [30]
    case 'hit': return [40, 40, 40]
    case 'hurt': return [160]
    case 'win': return [60, 60, 60, 60, 180]
  }
}

/** The same for a pad, which takes one length and two strengths: the heavy motor is kept for your own tank. */
export function rumbleFor(kind: Buzz): { duration: number; weak: number; strong: number } {
  const duration = buzzPattern(kind).reduce((a, n) => a + n, 0)
  const strong = kind === 'hurt' ? 1 : kind === 'win' ? 0.6 : kind === 'fire' ? 0.4 : 0.2
  return { duration, weak: kind === 'hurt' ? 0.8 : 0.5, strong }
}

/** On unless switched off, and never for someone who asked their device for less motion. */
export const buzzAllowed = (saved: string | null, reducedMotion: boolean, supported: boolean): boolean => supported && !reducedMotion && saved !== 'off'

const KEY = 'shellfall.buzz'
const read = (): string | null => { try { return localStorage.getItem(KEY) } catch { return null } }
const calm = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
type Rumbler = { playEffect(type: string, params: { duration: number; weakMagnitude: number; strongMagnitude: number }): Promise<unknown> }
const rumbler = (): Rumbler | null => (activePad() as unknown as { vibrationActuator?: Rumbler } | null)?.vibrationActuator ?? null

export const haptics = {
  /** a phone that can buzz, or a pad in use that can rumble */
  supported: (): boolean => (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') || !!rumbler(),
  on: (): boolean => read() !== 'off',
  set(on: boolean): void { try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* it lasts for this visit only */ } },
}

/** A short buzz for something the player did or that happened to them. Quietly does nothing where it cannot or should not. */
export function buzz(kind: Buzz): void {
  if (!buzzAllowed(read(), calm(), haptics.supported())) return
  try {
    const pad = rumbler()
    if (pad) { const r = rumbleFor(kind); void pad.playEffect('dual-rumble', { duration: r.duration, weakMagnitude: r.weak, strongMagnitude: r.strong }).catch(() => {}) }
    else navigator.vibrate(buzzPattern(kind))
  } catch { /* a buzz is never worth an error */ }
}
