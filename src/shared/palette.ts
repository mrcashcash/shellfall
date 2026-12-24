import { PALETTE } from './match'

/**
 * Colours for players who cannot tell red from green. Seat for seat they stand in for PALETTE, and every pair
 * differs in lightness or in blue against yellow, the two things that kind of sight keeps.
 * In order: rust, sky blue, yellow, deep blue, near black, orange, grey, white.
 */
export const FRIENDLY = [0x8f3d00, 0x56b4e9, 0xf0e442, 0x0058b0, 0x26262b, 0xe69f00, 0x8e8e8e, 0xf2f2f2]

const TEAMS = [0xffc857, 0x7fd6ff], FRIENDLY_TEAMS = [0xffb000, 0x4c8dff]

/** The colour of the nth seat. */
export const colourOf = (index: number, friendly: boolean): number => {
  const list = friendly ? FRIENDLY : PALETTE
  return list[((index % list.length) + list.length) % list.length]
}

export const teamColour = (team: number, friendly: boolean): number => (friendly ? FRIENDLY_TEAMS : TEAMS)[team === 0 ? 0 : 1]

/** A player's colour as it should be drawn: the server sends one of PALETTE, and the friendly set swaps it seat for seat. */
export function shownColour(color: number, friendly: boolean): number {
  const i = friendly ? PALETTE.indexOf(color) : -1
  return i < 0 ? color : FRIENDLY[i]
}

/** How light a colour is (0 to 100) and how far it leans to yellow (+) or blue (-): the L and b of CIE Lab. */
export function lightAndBlue(color: number): [number, number] {
  const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
  const r = lin((color >> 16) & 255), g = lin((color >> 8) & 255), b = lin(color & 255)
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * (24389 / 27) + 16) / 116)
  const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b), z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883)
  return [116 * y - 16, 200 * (y - z)]
}
