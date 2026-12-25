import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { Mat } from '../src/client/scene/build'
import { VEHICLES } from '../src/client/scene/vehicles'
import { SYSTEM, apply, createMatch, type Effect, type Match } from '../src/shared/match'
import { flatTerrain } from '../src/shared/terrain'
import { BODIES, SHIELD_POINTS } from '../src/shared/weapons'

const plain = new THREE.MeshBasicMaterial()
const mats = Object.fromEntries(['paint', 'steel', 'bright', 'rubber', 'glass', 'lamp', 'beacon', 'canvas', 'red', 'green', 'duct'].map(k => [k, plain])) as unknown as Record<Mat, THREE.Material>
const T0 = 1_000_000
const rejects = (fx: Effect[]) => fx.filter(e => e.e === 'reject').length

function roundWith(body: number, set?: (m: Match) => void): Match {
  const m = createMatch('ABCDE', 7)
  for (const id of ['a', 'b']) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, T0)
  expect(rejects(apply(m, 'a', { a: 'setup', body }, T0))).toBe(0)
  set?.(m)
  apply(m, 'a', { a: 'start' }, T0)
  return m
}
const tank = (m: Match, id: string) => m.world!.tanks.find(t => t.id === id)!

describe('the eight tank bodies', () => {
  it('hands each newcomer the next body in turn, so a full room of bots shows all eight', () => {
    const m = createMatch('ABCDE', 7)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0)
    for (let i = 0; i < 7; i++) expect(rejects(apply(m, 'a', { a: 'addBot', skill: 1 }, T0))).toBe(0)
    expect(m.players.map(p => p.body)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })
  it('are eight, each with a name of its own and a way of getting about', () => {
    expect(BODIES).toHaveLength(8)
    expect(new Set(BODIES.map(b => b.name)).size).toBe(8)
    for (const b of BODIES) expect([0, 1, 2, 3]).toContain(b.drive)
    // the first four are what they always were
    expect(BODIES.slice(0, 4).map(b => [b.name, b.hp, b.fuel, b.chutes, b.drive])).toEqual([['Wedge', 100, 0, 0, 0], ['Crawler', 106, 0, 0, 1], ['Hover', 95, 25, 0, 2], ['Walker', 96, 0, 1, 3]])
  })
  it('each have a model that matches how they move and fits the space a tank takes', () => {
    expect(VEHICLES).toHaveLength(8)
    VEHICLES.forEach((make, i) => {
      const v = make(), drive = BODIES[i].drive
      expect(v.hover, BODIES[i].name).toBe(drive === 2)
      expect(v.legs.length > 0, BODIES[i].name).toBe(drive === 3)
      expect(v.fans.length > 0, BODIES[i].name).toBe(drive === 2)
      expect(v.vents).toHaveLength(3)
      const hull = v.hull.build(mats), box = new THREE.Box3().setFromObject(hull)
      for (const l of v.legs) box.expandByObject(l.b.build(mats))
      expect(hull.children.length).toBeGreaterThan(0)
      expect(v.turret.build(mats).children.length).toBeGreaterThan(0)
      expect(v.gun.build(mats).children.length).toBeGreaterThan(0)
      expect(box.min.y, BODIES[i].name).toBeGreaterThan(-0.2)
      expect(box.min.y, BODIES[i].name).toBeLessThan(0.45)
      expect(box.max.x - box.min.x, BODIES[i].name).toBeLessThan(6.6)
      expect(box.max.z - box.min.z, BODIES[i].name).toBeLessThan(5.6)
    })
  })
  it('can all be chosen in the lobby, and nothing past the last', () => {
    for (let body = 0; body < 8; body++) expect(roundWith(body).players[0].body).toBe(body)
    const m = createMatch('ABCDE', 7)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0)
    expect(rejects(apply(m, 'a', { a: 'setup', body: 8 }, T0))).toBe(1)
    expect(rejects(apply(m, 'a', { a: 'setup', body: -1 }, T0))).toBe(1)
    expect(rejects(apply(m, 'a', { a: 'setup', body: 1.5 }, T0))).toBe(1)
  })
  it('gives the Bulwark a small shield every round, on top of one that was bought', () => {
    expect(tank(roundWith(4), 'a')).toMatchObject({ hp: 92, shield: 25 })
    expect(tank(roundWith(4, m => { m.players[0].items.shield = 1 }), 'a').shield).toBe(SHIELD_POINTS + 25)
    expect(tank(roundWith(4), 'b').shield).toBe(0)
  })
  it('gives the Rover a little fuel and one free fall, and the Manta a full tank', () => {
    // everyone starts with what is in the opening kit; the other tank here is a Crawler, which adds nothing
    const rover = roundWith(5), manta = roundWith(6)
    expect(tank(rover, 'a')).toMatchObject({ hp: 90, fuel: 15, chutes: tank(rover, 'b').chutes + 1 })
    expect(tank(manta, 'a')).toMatchObject({ hp: 88, fuel: 45, chutes: tank(manta, 'b').chutes })
  })
  it('lets the Strider mend a little at the start of each of its turns', () => {
    const m = roundWith(7)
    m.world!.terrain = flatTerrain(10)
    m.world!.structs = []
    m.crates = []
    m.fires = []
    tank(m, 'a').pos = { x: 0, y: 10, z: 0 }
    tank(m, 'b').pos = { x: 100, y: 10, z: 0 }
    m.turn = m.order.indexOf('b')
    expect(tank(m, 'a').max).toBe(94)
    tank(m, 'a').hp = 50
    apply(m, SYSTEM, { a: 'timeout' }, T0 + 600_000)
    expect(m.order[m.turn]).toBe('a')
    expect(tank(m, 'a').hp).toBe(52)
  })
  it('does not carry what a body gives into the next round as if it had been bought', () => {
    let had = 0
    const m = roundWith(5, k => { had = k.players[0].items.chute })
    m.world!.tanks.find(t => t.id === 'b')!.hp = 0
    m.world!.tanks.find(t => t.id === 'b')!.alive = false
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    apply(m, SYSTEM, { a: 'timeout' }, T0 + 1)
    expect(m.players[0].items.fuel ?? 0).toBe(0)
    expect(m.players[0].items.chute).toBe(had)
  })
})
