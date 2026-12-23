import { TANK_HP } from '../src/shared/constants'
import type { World } from '../src/shared/sim'
import { flatTerrain } from '../src/shared/terrain'
import type { Aim, Tank, WeaponId } from '../src/shared/types'

export function tank(id: string, x: number, z: number, y = 10): Tank {
  return { id, pos: { x, y, z }, hp: TANK_HP, shield: 0, chutes: 0, fuel: 0, alive: true, heading: 0, elevation: 45, power: 50, weapon: 'slug' }
}

/** Flat ground at y=10, no wind. Tanks are given as [id, x, z]. */
export function flatWorld(...tanks: [string, number, number][]): World {
  return { terrain: flatTerrain(10), tanks: tanks.map(([id, x, z]) => tank(id, x, z)), wind: { x: 0, y: 0, z: 0 } }
}

export const aim = (weapon: WeaponId, power = 50, elevation = 45, heading = 0): Aim => ({ heading, elevation, power, weapon })
