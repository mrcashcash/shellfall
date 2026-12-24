import { describe, expect, it } from 'vitest'
import { frameReader, levelFor, startLevel } from '../src/client/scene/sky/quality'

describe('picture quality', () => {
  it("keeps the player's own choice over everything else", () => {
    expect(startLevel('low', 'high', false)).toBe('low')
    expect(startLevel('high', 'low', true)).toBe('high')
    expect(startLevel('normal', null, true)).toBe('normal')
  })
  it('starts small screens low, and others at what was read last time', () => {
    expect(startLevel(null, 'high', true)).toBe('low')
    expect(startLevel('auto', 'low', false)).toBe('low')
    expect(startLevel(null, null, false)).toBe('normal')
    expect(startLevel(null, 'rubbish', false)).toBe('normal')
  })
  it('steps down one level when frames are slow and up when they are quick', () => {
    expect(levelFor('normal', 24)).toBe('low')
    expect(levelFor('high', 38)).toBe('normal')
    expect(levelFor('normal', 50)).toBe('normal')
    expect(levelFor('normal', 60)).toBe('high')
    expect(levelFor('high', 60)).toBe('high')
    // a low picture that runs well says nothing about how a fuller one would run
    expect(levelFor('low', 60)).toBe('low')
  })
  it('gives the sharpest picture only to whoever asks for it', () => {
    expect(startLevel('ultra', null, true)).toBe('ultra')
    // a reading never chooses it, and a stored one that claims to is not believed
    expect(levelFor('high', 144)).toBe('high')
    expect(startLevel(null, 'ultra', false)).toBe('normal')
    expect(levelFor('ultra', 60)).toBe('ultra')
    expect(levelFor('ultra', 30)).toBe('high')
  })
  it('reads the middle frame over two seconds, after a warm-up', () => {
    const r = frameReader()
    let out: number | null = null, t = 0
    for (; t < 1.4; t += 0.1) expect(r(0.1)).toBe(null)
    for (let i = 0; i < 300 && out === null; i++) out = r(i % 40 === 0 ? 0.09 : 1 / 60)
    expect(out).toBeCloseTo(60, 0)
    expect(r(1 / 60)).toBe(null)
  })
  it('starts over after a long gap, which means the page was hidden', () => {
    const r = frameReader()
    for (let t = 0; t < 3; t += 1 / 60) r(1 / 60)
    expect(r(1)).toBe(null)
    let out: number | null = null, time = 0
    while (out === null && time < 10) { out = r(1 / 30); time += 1 / 30 }
    expect(time).toBeGreaterThan(3)
    expect(out).toBeCloseTo(30, 0)
  })
})
