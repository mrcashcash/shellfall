import { describe, expect, it } from 'vitest'
import { beatFor } from '../src/client/scene/show/beat'

describe('the beat a hit holds', () => {
  it('nearly stops for a moment on a kill', () => {
    expect(beatFor({ kill: true, direct: false, dmg: 30, last: false })).toEqual({ hold: 0.12, rate: 0.1 })
  })
  it('holds half as long on a hard direct hit', () => {
    expect(beatFor({ kill: false, direct: true, dmg: 40, last: false })).toEqual({ hold: 0.06, rate: 0.1 })
    expect(beatFor({ kill: false, direct: true, dmg: 39, last: false }).hold).toBe(0)
  })
  it('lets an ordinary hit pass at full speed', () => {
    expect(beatFor({ kill: false, direct: false, dmg: 60, last: false })).toEqual({ hold: 0, rate: 1 })
  })
  it('adds nothing to the shot that ends a round, which already plays slowly', () => {
    expect(beatFor({ kill: true, direct: true, dmg: 90, last: true })).toEqual({ hold: 0, rate: 1 })
  })
  it('holds half as long for a player who asked for less motion', () => {
    expect(beatFor({ kill: true, direct: false, dmg: 30, last: false }, true)).toEqual({ hold: 0.06, rate: 0.1 })
  })
})
