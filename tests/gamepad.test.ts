import { describe, expect, it } from 'vitest'
import { DEAD_ZONE, PAD_HOLD_MS, padActions, type PadMemo, type PadState } from '../src/client/gamepad'

const pad = (axes: number[] = [0, 0, 0, 0], down: number[] = [], values: Record<number, number> = {}): PadState => ({
  axes, buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down.includes(i), value: values[i] ?? (down.includes(i) ? 1 : 0) })),
})
const fresh: PadMemo = {}

describe('a stick near the middle', () => {
  it('does nothing inside the dead zone', () => {
    expect(DEAD_ZONE).toBe(0.25)
    const r = padActions(pad([0.2, -0.24, 0.1, 0.25]), fresh, 0)
    expect(r.taps).toEqual([])
    expect([r.turn, r.tilt, r.push]).toEqual([0, 0, 0])
  })
  it('acts just outside it', () => {
    expect(padActions(pad([0.3, 0, 0, 0]), fresh, 0).taps).toEqual(['right'])
    expect(padActions(pad([-0.3, 0, 0, 0]), fresh, 0).taps).toEqual(['left'])
  })
})

describe('directions', () => {
  it('reads the left stick: sideways turns, up raises the barrel', () => {
    expect(padActions(pad([0, -1, 0, 0]), fresh, 0).taps).toEqual(['up'])
    expect(padActions(pad([0, 1, 0, 0]), fresh, 0).taps).toEqual(['down'])
  })
  it('reads the d-pad the same way', () => {
    expect(padActions(pad(undefined, [14]), fresh, 0).taps).toEqual(['left'])
    expect(padActions(pad(undefined, [15]), fresh, 0).taps).toEqual(['right'])
    expect(padActions(pad(undefined, [12]), fresh, 0).taps).toEqual(['up'])
    expect(padActions(pad(undefined, [13]), fresh, 0).taps).toEqual(['down'])
  })
  it('sets power with the triggers or the right stick', () => {
    expect(padActions(pad(undefined, [], { 7: 0.8 }), fresh, 0).taps).toEqual(['powerUp'])
    expect(padActions(pad(undefined, [], { 6: 0.8 }), fresh, 0).taps).toEqual(['powerDown'])
    expect(padActions(pad([0, 0, 0, -1]), fresh, 0).taps).toEqual(['powerUp'])
    expect(padActions(pad([0, 0, 0, 1]), fresh, 0).taps).toEqual(['powerDown'])
  })
  it('steps once on the press, then repeats while held, like a held key', () => {
    const held = pad([1, 0, 0, 0])
    const a = padActions(held, fresh, 1000)
    expect(a.taps).toEqual(['right'])
    expect(a.turn).toBe(0)
    const b = padActions(held, a.memo, 1000 + PAD_HOLD_MS - 20)
    expect(b.taps).toEqual([])
    expect(b.turn).toBe(0)
    const c = padActions(held, b.memo, 1000 + PAD_HOLD_MS + 20)
    expect(c.taps).toEqual([])
    expect(c.turn).toBe(1)
    const d = padActions(held, c.memo, 3000)
    expect(d.turn).toBe(1)
    // letting go stops it, and the next push is a fresh step
    const e = padActions(pad(), d.memo, 3016)
    expect(e.turn).toBe(0)
    expect(padActions(held, e.memo, 3032).taps).toEqual(['right'])
  })
  it('cancels out when both ways are held', () => {
    const both = pad(undefined, [14, 15])
    const a = padActions(both, fresh, 0)
    expect(padActions(both, a.memo, 1000).turn).toBe(0)
  })
})

describe('buttons', () => {
  it('fires once for each press of A, however long it is held', () => {
    const a = padActions(pad(undefined, [0]), fresh, 0)
    expect(a.taps).toEqual(['fire'])
    const b = padActions(pad(undefined, [0]), a.memo, 500)
    expect(b.taps).toEqual([])
    const c = padActions(pad(), b.memo, 600)
    expect(padActions(pad(undefined, [0]), c.memo, 700).taps).toEqual(['fire'])
  })
  it('changes shell once for each press of a bumper', () => {
    const a = padActions(pad(undefined, [5]), fresh, 0)
    expect(a.taps).toEqual(['nextShell'])
    expect(padActions(pad(undefined, [5]), a.memo, 900).taps).toEqual([])
    expect(padActions(pad(undefined, [4]), fresh, 0).taps).toEqual(['prevShell'])
  })
  it('copes with a pad that has fewer sticks and buttons', () => {
    expect(padActions({ axes: [], buttons: [] }, fresh, 0).taps).toEqual([])
  })
})
