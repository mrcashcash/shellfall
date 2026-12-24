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

import { debrisFate } from '../src/client/scene/show/beat'

describe('wreckage left on the ground', () => {
  it('lies where it fell until the round is cleared, once it has come to rest', () => {
    expect(debrisFate({ age: 3, underwater: false, order: 0, low: false })).toBe('fly')
    expect(debrisFate({ age: 9.5, underwater: false, order: 0, low: false })).toBe('rest')
    expect(debrisFate({ age: 400, underwater: false, order: 23, low: false })).toBe('rest')
  })
  it('is cleared when more than two dozen newer pieces lie about', () => {
    expect(debrisFate({ age: 400, underwater: false, order: 24, low: false })).toBe('go')
  })
  it('does not stay on a phone, or at the bottom of the sea', () => {
    expect(debrisFate({ age: 9.5, underwater: false, order: 0, low: true })).toBe('go')
    expect(debrisFate({ age: 9.5, underwater: true, order: 0, low: false })).toBe('go')
  })
})
