// Which finisher this device has armed: the choice on the chip beside Fire, kept from shot to shot.
import { isFinisher, type FinisherId } from '../shared/finish'

/** What the chip can hold: one of the finishers, or none at all. */
export type Armed = FinisherId | 'none'

export const ARMED_KEY = 'shellfall.finisher'

/** The armed finisher as this device last left it. The hand the first time, and whenever what is stored makes no sense. */
export function loadArmed(s: Pick<Storage, 'getItem'>): Armed {
  let v: string | null = null
  try { v = s.getItem(ARMED_KEY) } catch { /* storage is shut: start on the hand */ }
  return v === 'none' || isFinisher(v) ? v : 'hand'
}

/** Keep the choice for next time. Where storage is shut it lasts only as long as the page. */
export function saveArmed(s: Pick<Storage, 'setItem'>, a: Armed): void {
  try { s.setItem(ARMED_KEY, a) } catch { /* nothing to keep it in */ }
}
