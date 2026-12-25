import { describe, expect, it } from 'vitest'
import { ARMED_KEY, loadArmed, saveArmed, type Armed } from '../src/client/armed'
import { FINISHERS } from '../src/shared/finish'

/** A stand-in for localStorage that keeps what it is given. */
function fakeStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const kept = new Map<string, string>()
  return { getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)) } }
}

describe('the armed finisher', () => {
  it('remembers the armed finisher and starts on the hand', () => {
    const s = fakeStorage(); expect(loadArmed(s)).toBe('hand')
    saveArmed(s, 'none'); expect(loadArmed(s)).toBe('none')
    s.setItem(ARMED_KEY, 'garbage'); expect(loadArmed(s)).toBe('hand')
  })

  it('keeps every choice on the chip', () => {
    const s = fakeStorage()
    for (const a of [...FINISHERS, 'none'] as Armed[]) { saveArmed(s, a); expect(loadArmed(s)).toBe(a) }
  })

  it('is kept under the name the rest of the game uses for its settings', () => {
    expect(ARMED_KEY).toBe('shellfall.finisher')
  })

  it('reads as the hand, and saves nothing, where storage is shut', () => {
    const shut = { getItem: (): string | null => { throw new Error('shut') }, setItem: (): void => { throw new Error('shut') } }
    expect(loadArmed(shut)).toBe('hand')
    expect(() => saveArmed(shut, 'piano')).not.toThrow()
  })
})
