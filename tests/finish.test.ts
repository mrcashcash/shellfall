import { beforeEach, describe, expect, it } from 'vitest'
import { FINISHERS, FINISH_LEAD, FINISH_SECS, isFinisher } from '../src/shared/finish'
import { SYSTEM, apply, createMatch, funOn, type Match } from '../src/shared/match'

const T0 = 1_000_000

/** A lobby with a host `a` and a guest `b`. */
function lobby(...ids: string[]): Match {
  const m = createMatch('ABCDE', 123)
  for (const id of ids) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, T0)
  return m
}

describe('finishers and the funny moments setting', () => {
  let m: Match
  beforeEach(() => { m = lobby('a', 'b') })

  it('knows its three finishers and nothing else', () => {
    expect(FINISHERS).toEqual(['hand', 'strike', 'piano'])
    for (const junk of [undefined, null, 7, {}, 'none', 'HAND', 'x'.repeat(5000)]) expect(isFinisher(junk)).toBe(false)
    expect(isFinisher('piano')).toBe(true)
  })
  it('gives a finisher three seconds, starting a moment after the knock-out', () => {
    expect(FINISH_SECS).toBe(3)
    expect(FINISH_LEAD).toBe(0.4)
  })
  it('has funny moments on unless the host turned them off', () => {
    expect(funOn(m.config)).toBe(true)
    apply(m, 'a', { a: 'config', config: { fun: false } }, 0)
    expect(funOn(m.config)).toBe(false)
    apply(m, 'a', { a: 'config', config: { fun: 'yes' as never } }, 0)   // not a yes/no: ignored
    expect(funOn(m.config)).toBe(false)
  })
  it('lets only the host change it, and only in the lobby', () => {
    apply(m, 'b', { a: 'config', config: { fun: false } }, 0)
    expect(funOn(m.config)).toBe(true)
    apply(m, 'a', { a: 'start' }, T0)
    apply(m, 'a', { a: 'config', config: { fun: false } }, T0)
    expect(funOn(m.config)).toBe(true)
  })
})
