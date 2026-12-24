import { shownColour, teamColour } from '../shared/palette'

const KEY = 'shellfall.cb'
let on: boolean | undefined
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')

/** The colour-blind friendly set: a choice kept on this device. */
export const colours = {
  friendly: (): boolean => {
    if (on === undefined) { try { on = localStorage.getItem(KEY) === 'on' } catch { on = false } }
    return on
  },
  set(friendly: boolean): void {
    on = friendly
    try { localStorage.setItem(KEY, friendly ? 'on' : 'off') } catch { /* it lasts for this visit only */ }
    colours.apply()
  },
  /** a player's colour as it should be drawn */
  shown: (color: number): number => shownColour(color, colours.friendly()),
  /** The team colours live in the style sheet as two variables; `cb` on the page turns on the shapes that back the colours up. */
  apply(): void {
    if (typeof document === 'undefined') return
    const root = document.documentElement, f = colours.friendly()
    root.classList.toggle('cb', f)
    for (const side of [0, 1]) root.style.setProperty(`--side${side}`, hex(teamColour(side, f)))
  },
}
colours.apply()
