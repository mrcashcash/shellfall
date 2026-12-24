import { describe, expect, it } from 'vitest'
import { hullWatch } from '../src/client/scene/show/mend'

describe('hullWatch: spotting hull that came back', () => {
  it('reports what a tank gained since it was last seen in the same round', () => {
    const w = hullWatch()
    expect(w.see(1, [{ id: 'a', hp: 50, alive: true }])).toEqual([])
    expect(w.see(1, [{ id: 'a', hp: 58, alive: true }])).toEqual([{ id: 'a', gain: 8 }])
    expect(w.see(1, [{ id: 'a', hp: 58, alive: true }])).toEqual([])
  })
  it('says nothing about damage, a new round, or a tank seen for the first time', () => {
    const w = hullWatch()
    w.see(1, [{ id: 'a', hp: 50, alive: true }])
    expect(w.see(1, [{ id: 'a', hp: 20, alive: true }])).toEqual([])
    expect(w.see(2, [{ id: 'a', hp: 100, alive: true }, { id: 'b', hp: 100, alive: true }])).toEqual([])
  })
  it('ignores wrecks', () => {
    const w = hullWatch()
    w.see(1, [{ id: 'a', hp: 0, alive: false }])
    expect(w.see(1, [{ id: 'a', hp: 5, alive: false }])).toEqual([])
  })
})
