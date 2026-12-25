import type { WeaponId } from '../../shared/types'
import { FIRE_DAMAGE, WEAPONS } from '../../shared/weapons'

/** the shells set out by what they are for, in the order the shop shows them */
export const SHELF: [string, WeaponId[]][] = [
  ['hit', ['heavy', 'lance', 'dropshot', 'piercer', 'skipper', 'roller', 'seeker', 'mole', 'slowfuse', 'breaker', 'sunfall']],
  ['spread', ['trident', 'scatter', 'airburst']],
  ['fire', ['ember', 'napalm']],
  ['ground', ['burrower', 'furrow', 'quake', 'mud', 'smoke', 'magnet', 'mire', 'minelayer']],
  ['tools', ['shunt', 'sapper', 'patch']],
]
/** how many separate blasts one shot of these gives */
const PIECES: Partial<Record<WeaponId, number>> = { trident: 3, scatter: 5, airburst: 7 }

/** The figures printed on a shell's card: label and value, in order. */
export function shellFacts(id: WeaponId, cost: (base: number) => number = n => n): [string, string][] {
  const w = WEAPONS[id], n = PIECES[id], fire = id === 'ember' || id === 'napalm', out: [string, string][] = []
  if (fire) out.push(['fire', String(FIRE_DAMAGE)])
  else if (w.dmg > 0) out.push(['dmg', n ? `${n} × ${w.dmg}` : String(w.dmg)])
  out.push([w.dmg > 0 && !fire ? 'blast' : 'reach', String(w.blast)])
  out.push(['shot', `$${Math.round(cost(w.price) / w.pack)}`])
  return out
}
