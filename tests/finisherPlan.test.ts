import { describe, expect, it } from 'vitest'
import { finisherPlan, planEnd, type FinisherStep } from '../src/client/finisher'
import { FINISHERS, FINISH_SECS } from '../src/shared/finish'

const full = { calm: false, low: false }
const step = (p: FinisherStep[], cue: FinisherStep['cue']): FinisherStep => p.find(s => s.cue === cue)!

describe('finisher timelines', () => {
  it.each(FINISHERS)('%s fits in three seconds at every quality', k => {
    for (const low of [false, true]) {
      const p = finisherPlan(k, { calm: false, low })
      expect(p.length).toBeGreaterThan(0)
      expect(planEnd(p)).toBeLessThanOrEqual(3)
      expect(planEnd(p)).toBeLessThanOrEqual(FINISH_SECS)
      for (const s of p) expect(s.at).toBeGreaterThanOrEqual(0)
    }
  })

  it('is sorted by time', () => {
    for (const k of FINISHERS) for (const low of [false, true]) {
      const p = finisherPlan(k, { calm: false, low })
      expect(p.map(s => s.at)).toEqual([...p.map(s => s.at)].sort((a, b) => a - b))
    }
  })

  it('ends at the latest moment any step is still going', () => {
    expect(planEnd([])).toBe(0)
    expect(planEnd([{ at: 0, cue: 'plane', secs: 2.6 }, { at: 2.3, cue: 'sink' }])).toBe(2.6)
    expect(planEnd([{ at: 1, cue: 'slam' }])).toBe(1)
  })

  it('flattens the wreck at the slam, and under reduced motion flattens it with no show', () => {
    const p = finisherPlan('hand', full)
    expect(step(p, 'flat').at).toBe(step(p, 'slam').at)
    expect(finisherPlan('hand', { calm: true, low: false })).toEqual([{ at: 0, cue: 'flat' }])
    expect(finisherPlan('strike', { calm: true, low: false })).toEqual([])
    expect(finisherPlan('piano', { calm: true, low: false })).toEqual([])
  })

  it('brings the hand down under its shadow, slams where the fall ends, and lifts after', () => {
    const p = finisherPlan('hand', full)
    expect(p.map(s => s.cue)).toEqual(['shadow', 'hand', 'slam', 'flat', 'lift'])
    const hand = step(p, 'hand')
    expect(step(p, 'shadow').at).toBeLessThan(hand.at)
    expect(step(p, 'slam').at).toBeCloseTo(hand.at + hand.secs!, 6)
    expect(step(p, 'lift').at).toBeGreaterThan(step(p, 'slam').at)
  })

  it('drops seven bombs, three on a slow machine, and the sink last', () => {
    for (const [low, n] of [[false, 7], [true, 3]] as const) {
      const p = finisherPlan('strike', { calm: false, low })
      const bombs = p.filter(s => s.cue === 'bomb')
      expect(bombs.length).toBe(n)
      for (const b of bombs) { expect(b.at).toBeGreaterThanOrEqual(0.7); expect(b.at).toBeLessThanOrEqual(2.0) }
      expect(new Set(bombs.map(b => b.at)).size).toBe(n)
      const sink = step(p, 'sink')
      for (const b of bombs) expect(sink.at).toBeGreaterThan(b.at)
      expect(p.filter(s => s.cue === 'sink').length).toBe(1)
      expect(p[0]).toMatchObject({ at: 0, cue: 'plane' })
    }
  })

  it('leaves a beat of silence between the anvil landing and the piano', () => {
    const p = finisherPlan('piano', full)
    const anvil = step(p, 'anvil'), piano = step(p, 'piano'), keys = step(p, 'keys')
    expect(piano.at - (anvil.at + anvil.secs!)).toBeGreaterThanOrEqual(0.8)
    expect(p.filter(s => s.at > anvil.at && s.at < piano.at)).toEqual([])
    // the keys scatter as the piano lands
    expect(keys.at).toBeCloseTo(piano.at + piano.secs!, 6)
  })

  it('tells the same story on a slow machine', () => {
    expect(finisherPlan('hand', { calm: false, low: true })).toEqual(finisherPlan('hand', full))
    expect(finisherPlan('piano', { calm: false, low: true })).toEqual(finisherPlan('piano', full))
  })

  it('hands out a fresh list each time', () => {
    const a = finisherPlan('hand', full)
    a[0].at = 99; a.pop()
    expect(finisherPlan('hand', full)[0].at).toBe(0)
    expect(finisherPlan('hand', full).length).toBe(5)
  })
})

describe('the toast for a finisher', () => {
  it('has a line for every finisher that names who did it and to whom', async () => {
    const { en } = await import('../src/client/lang/en')
    const { format } = await import('../src/client/i18n')
    const words = en as Record<string, string>
    for (const k of FINISHERS) {
      const line = words[`game.finish.${k}`]
      expect(line, k).toBeTruthy()
      const said = format(line, { by: 'Ana', name: 'Ben' })
      expect(said, k).toContain('Ana')
      expect(said, k).toContain('Ben')
      expect(said, k).not.toMatch(/[{}]/)
    }
    expect(format(words['game.finish.hand'], { by: 'Ana', name: 'Ben' })).toBe('Ana flattened Ben')
  })
})
