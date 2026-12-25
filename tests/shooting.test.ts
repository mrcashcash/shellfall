import { describe, expect, it } from 'vitest'
import {
  LONG_SHOT, STRONG_WIND, UNAIMED, addShooting, cleanShooting, emptyShooting, figures, grade, keepShooting, noteShot, trimRecent,
  type Shooting, type Shot,
} from '../src/shared/shooting'

const shot = (over: Partial<Shot> = {}): Shot => ({
  weapon: 'shell', dealt: 0, direct: false, distance: 50, wind: 0, firstOfRound: false, kills: 0, own: 0, ranged: [], ...over,
})
const after = (...shots: Partial<Shot>[]): Shooting => {
  const s = emptyShooting()
  for (const one of shots) noteShot(s, shot(one))
  return s
}
const withShots = (shots: number): Shooting => ({ ...emptyShooting(), shots })

describe('the constants', () => {
  it('are the agreed numbers', () => {
    expect(LONG_SHOT).toBe(120)
    expect(STRONG_WIND).toBe(5)
    expect([...UNAIMED].sort()).toEqual(['magnet', 'minelayer', 'mire', 'mud', 'patch', 'sapper', 'slowfuse', 'smoke'])
  })

  it('an empty record is all zeros', () => {
    expect(emptyShooting()).toEqual({
      shots: 0, hits: 0, direct: 0, first: 0, firstTries: 0, long: 0, longest: 0, windShots: 0, windHits: 0,
      kills: 0, own: 0, dmg: 0, best: 0, toRange: 0, ranged: 0, shells: {},
    })
    expect(emptyShooting()).not.toBe(emptyShooting())
    expect(emptyShooting().shells).not.toBe(emptyShooting().shells)
  })
})

describe('noteShot', () => {
  it('a miss raises shots only', () => {
    const s = after({ dealt: 0, direct: true, distance: 300 })
    expect(s).toEqual({ ...emptyShooting(), shots: 1, shells: { shell: { shots: 1, hits: 0, dmg: 0 } } })
  })

  it('a direct hit raises hits and direct', () => {
    const s = after({ dealt: 30, direct: true })
    expect(s.shots).toBe(1)
    expect(s.hits).toBe(1)
    expect(s.direct).toBe(1)
    expect(s.dmg).toBe(30)
    expect(s.best).toBe(30)
    expect(s.shells).toEqual({ shell: { shots: 1, hits: 1, dmg: 30 } })
  })

  it('a splash hit raises hits but not direct', () => {
    const s = after({ dealt: 12, direct: false })
    expect(s.hits).toBe(1)
    expect(s.direct).toBe(0)
  })

  it('an unaimed shell changes neither shots nor hits but is counted under shells', () => {
    for (const weapon of UNAIMED) {
      const s = after({ weapon, dealt: 9, direct: true, distance: 400, wind: 9, firstOfRound: true, ranged: [3, 4] })
      expect(s).toEqual({ ...emptyShooting(), shells: { [weapon]: { shots: 1, hits: 1, dmg: 9 } } })
    }
  })

  it('longest keeps the maximum, and only hits count', () => {
    const s = after({ dealt: 5, distance: 80 }, { dealt: 5, distance: 200 }, { dealt: 5, distance: 60 }, { dealt: 0, distance: 900 })
    expect(s.longest).toBe(200)
  })

  it('best keeps the biggest single shot', () => {
    expect(after({ dealt: 20 }, { dealt: 55 }, { dealt: 10 }).best).toBe(55)
  })

  it('a hit at distance 119 is not long and at 120 is', () => {
    expect(after({ dealt: 5, distance: 119 }).long).toBe(0)
    expect(after({ dealt: 5, distance: 120 }).long).toBe(1)
    expect(after({ dealt: 0, distance: 120 }).long).toBe(0)
  })

  it('wind 4.9 is not a wind shot and 5 is', () => {
    const calm = after({ dealt: 5, wind: 4.9 })
    expect([calm.windShots, calm.windHits]).toEqual([0, 0])
    const hit = after({ dealt: 5, wind: 5 })
    expect([hit.windShots, hit.windHits]).toEqual([1, 1])
    const miss = after({ dealt: 0, wind: 5 })
    expect([miss.windShots, miss.windHits]).toEqual([1, 0])
  })

  it('counts first-of-round tries and the ones that land', () => {
    const s = after({ firstOfRound: true, dealt: 0 }, { firstOfRound: true, dealt: 8 }, { firstOfRound: false, dealt: 8 })
    expect(s.firstTries).toBe(2)
    expect(s.first).toBe(1)
  })

  it('adds up ranged tries', () => {
    const s = after({ ranged: [3, 5] }, { ranged: [] }, { ranged: [1], dealt: 4 })
    expect(s.toRange).toBe(9)
    expect(s.ranged).toBe(3)
  })

  it('always counts kills and own, even for an unaimed shell', () => {
    const s = after({ kills: 2, own: 1 }, { weapon: 'mud', kills: 1, own: 2 })
    expect(s.kills).toBe(3)
    expect(s.own).toBe(3)
  })

  it('keeps a tally per shell', () => {
    const s = after({ weapon: 'nuke', dealt: 40 }, { weapon: 'nuke' }, { weapon: 'shell', dealt: 5 })
    expect(s.shells).toEqual({ nuke: { shots: 2, hits: 1, dmg: 40 }, shell: { shots: 1, hits: 1, dmg: 5 } })
  })

  it('is not fooled by a weapon named like something every object has', () => {
    const s = after({ weapon: 'constructor', dealt: 5 }, { weapon: 'constructor' })
    expect(Object.hasOwn(s.shells, 'constructor')).toBe(true)
    expect(s.shells['constructor']).toEqual({ shots: 2, hits: 1, dmg: 5 })
  })
})

describe('addShooting', () => {
  const a = (): Shooting => ({
    shots: 10, hits: 5, direct: 2, first: 1, firstTries: 3, long: 1, longest: 150, windShots: 4, windHits: 2,
    kills: 3, own: 1, dmg: 200, best: 40, toRange: 7, ranged: 2,
    shells: { shell: { shots: 8, hits: 4, dmg: 150 }, mud: { shots: 2, hits: 0, dmg: 0 } },
  })
  const b = (): Shooting => ({
    shots: 6, hits: 3, direct: 1, first: 2, firstTries: 2, long: 0, longest: 90, windShots: 1, windHits: 1,
    kills: 1, own: 0, dmg: 100, best: 70, toRange: 3, ranged: 1,
    shells: { shell: { shots: 4, hits: 2, dmg: 60 }, nuke: { shots: 2, hits: 1, dmg: 40 } },
  })

  it('sums the counters and takes the max of longest and best', () => {
    expect(addShooting(a(), b())).toEqual({
      shots: 16, hits: 8, direct: 3, first: 3, firstTries: 5, long: 1, longest: 150, windShots: 5, windHits: 3,
      kills: 4, own: 1, dmg: 300, best: 70, toRange: 10, ranged: 3,
      shells: { shell: { shots: 12, hits: 6, dmg: 210 }, mud: { shots: 2, hits: 0, dmg: 0 }, nuke: { shots: 2, hits: 1, dmg: 40 } },
    })
  })

  it('does not mutate its inputs or share their tallies', () => {
    const x = a()
    const y = b()
    const sum = addShooting(x, y)
    expect(x).toEqual(a())
    expect(y).toEqual(b())
    sum.shells.mud.shots = 99
    sum.shells.nuke.shots = 99
    expect(x).toEqual(a())
    expect(y).toEqual(b())
  })

  it('adding nothing changes nothing', () => {
    expect(addShooting(a(), emptyShooting())).toEqual(a())
    expect(addShooting(emptyShooting(), emptyShooting())).toEqual(emptyShooting())
  })
})

describe('trimRecent', () => {
  it('keeps the newest matches, oldest first', () => {
    const list = Array.from({ length: 25 }, (_, i) => ({ ...withShots(1), kills: i }))
    const kept = trimRecent(list)
    expect(kept).toHaveLength(20)
    expect(kept[0].kills).toBe(5)
    expect(kept[19].kills).toBe(24)
    expect(trimRecent(list, 200, 3).map(s => s.kills)).toEqual([22, 23, 24])
  })

  it('drops older matches while there are too many shots', () => {
    const list = [withShots(90), withShots(80), withShots(70), withShots(60)]
    expect(trimRecent(list).map(s => s.shots)).toEqual([70, 60])
    expect(trimRecent(list, 210).map(s => s.shots)).toEqual([80, 70, 60])
    expect(trimRecent(list, 300).map(s => s.shots)).toEqual([90, 80, 70, 60])
    expect(trimRecent(list, 100, 20).map(s => s.shots)).toEqual([60])
  })

  it('is never empty for a non-empty list', () => {
    expect(trimRecent([withShots(10), withShots(500)]).map(s => s.shots)).toEqual([500])
    expect(trimRecent([withShots(10), withShots(5)], 0, 0).map(s => s.shots)).toEqual([5])
    expect(trimRecent([])).toEqual([])
  })

  it('leaves the list it was given alone', () => {
    const list = [withShots(150), withShots(150)]
    trimRecent(list)
    expect(list.map(s => s.shots)).toEqual([150, 150])
  })
})

describe('figures', () => {
  it('are all 0 when there is nothing to divide by', () => {
    expect(figures(emptyShooting())).toEqual({
      hitRate: 0, directRate: 0, firstRate: 0, longShare: 0, windRate: 0, dmgPerShot: 0, shotsPerKill: 0, toRange: 0, favourite: null,
    })
    const f = figures({ ...emptyShooting(), shots: 5, toRange: 4 })
    expect(f.shotsPerKill).toBe(0)
    expect(f.toRange).toBe(0)
    expect(f.directRate).toBe(0)
  })

  it('are the plain ratios', () => {
    const f = figures({
      shots: 20, hits: 10, direct: 4, first: 1, firstTries: 4, long: 5, longest: 0, windShots: 8, windHits: 2,
      kills: 5, own: 0, dmg: 300, best: 0, toRange: 9, ranged: 3, shells: {},
    })
    expect(f).toEqual({
      hitRate: 0.5, directRate: 0.4, firstRate: 0.25, longShare: 0.5, windRate: 0.25, dmgPerShot: 15, shotsPerKill: 4, toRange: 3, favourite: null,
    })
  })

  it('names the most fired shell, the first in the alphabet on a tie', () => {
    const shells = (o: Record<string, number>) => ({
      ...emptyShooting(), shells: Object.fromEntries(Object.entries(o).map(([id, shots]) => [id, { shots, hits: 0, dmg: 0 }])),
    })
    expect(figures(shells({ shell: 3, nuke: 7, mud: 1 })).favourite).toBe('nuke')
    expect(figures(shells({ shell: 4, nuke: 4, mud: 4 })).favourite).toBe('mud')
    expect(figures(shells({ zed: 2 })).favourite).toBe('zed')
  })
})

describe('grade', () => {
  /** a record over 200 shots: trust is 1, so the score is the weighted figures alone */
  const record = (hits: number, direct: number, rest: boolean): Shooting => ({
    ...emptyShooting(), shots: 200, hits, direct,
    first: rest ? 10 : 0, firstTries: 10, long: rest ? hits : 0, windShots: 10, windHits: rest ? 10 : 0,
  })

  it('no shots is score 0, letter D, trust 0', () => {
    expect(grade(emptyShooting())).toEqual({ score: 0, letter: 'D', trust: 0 })
  })

  it('ten perfect shots are not enough to be trusted', () => {
    const s = after(...Array.from({ length: 10 }, () => ({ dealt: 50, direct: true, firstOfRound: true, distance: 200, wind: 8 })))
    const g = grade(s)
    expect(g.trust).toBeCloseTo(0.2)
    expect(g.score).toBeLessThan(25)
    expect(g.score).toBe(20)
    expect(g.letter).toBe('D')
  })

  it('200 shots at 50% hits and nothing else is exactly 20', () => {
    expect(grade({ ...emptyShooting(), shots: 200, hits: 100 })).toEqual({ score: 20, letter: 'D', trust: 1 })
  })

  it('the five weights give 100 for a perfect record', () => {
    expect(grade(record(200, 200, true))).toEqual({ score: 100, letter: 'S', trust: 1 })
    const fifty = { ...emptyShooting(), shots: 50, hits: 50, direct: 50, first: 5, firstTries: 5, long: 50, windShots: 5, windHits: 5 }
    expect(grade(fifty)).toEqual({ score: 100, letter: 'S', trust: 1 })
  })

  it('each weight on its own', () => {
    const base = { ...emptyShooting(), shots: 200 }
    expect(grade({ ...base, hits: 200 }).score).toBe(40)
    expect(grade({ ...base, first: 4, firstTries: 4 }).score).toBe(15)
    expect(grade({ ...base, windShots: 4, windHits: 4 }).score).toBe(10)
    expect(grade({ ...base, hits: 200, direct: 200 }).score).toBe(60)
    expect(grade({ ...base, hits: 200, long: 200 }).score).toBe(55)
  })

  it('trust never goes past 1', () => {
    expect(grade(withShots(25)).trust).toBe(0.5)
    expect(grade(withShots(50)).trust).toBe(1)
    expect(grade(withShots(5000)).trust).toBe(1)
  })

  it('S starts at 85', () => {
    expect(grade(record(120, 120, true))).toMatchObject({ score: 84, letter: 'A' })
    expect(grade(record(125, 125, true))).toMatchObject({ score: 85, letter: 'S' })
  })

  it('A starts at 70', () => {
    expect(grade(record(45, 45, true))).toMatchObject({ score: 69, letter: 'B' })
    expect(grade(record(50, 50, true))).toMatchObject({ score: 70, letter: 'A' })
  })

  it('B starts at 55', () => {
    expect(grade(record(200, 140, false))).toMatchObject({ score: 54, letter: 'C' })
    expect(grade(record(200, 150, false))).toMatchObject({ score: 55, letter: 'B' })
  })

  it('C starts at 40', () => {
    expect(grade(record(195, 0, false))).toMatchObject({ score: 39, letter: 'D' })
    expect(grade(record(200, 0, false))).toMatchObject({ score: 40, letter: 'C' })
  })
})

describe('cleanShooting', () => {
  it('gives an empty record for anything that is not an object', () => {
    for (const raw of [null, undefined, 'shots', 7, true, () => 1]) expect(cleanShooting(raw)).toEqual(emptyShooting())
    expect(cleanShooting([1, 2, 3])).toEqual(emptyShooting())
    expect(cleanShooting({})).toEqual(emptyShooting())
  })

  it('keeps a good record as it is, in a new object', () => {
    const good = after({ dealt: 30, direct: true, distance: 140, wind: 6, firstOfRound: true, kills: 1, ranged: [2] }, { weapon: 'mud' })
    const clean = cleanShooting(JSON.parse(JSON.stringify(good)))
    expect(clean).toEqual(good)
    expect(cleanShooting(good)).not.toBe(good)
    expect(cleanShooting(good).shells).not.toBe(good.shells)
  })

  it('turns negative numbers, NaN and anything that is not a number into 0', () => {
    const clean = cleanShooting({
      shots: -5, hits: NaN, direct: '7', first: null, firstTries: Infinity, long: -Infinity, longest: {}, windShots: [3], windHits: true,
      kills: 4, own: -0.2, dmg: 12.6, best: 3.2,
    })
    expect(clean).toEqual({ ...emptyShooting(), kills: 4, dmg: 13, best: 3 })
  })

  it('caps huge numbers', () => {
    const clean = cleanShooting({ shots: 1e12, dmg: Number.MAX_VALUE, best: 1_000_001, hits: 1_000_000, shells: { shell: { shots: 5e9, hits: 2, dmg: 1e300 } } })
    expect(clean.shots).toBe(1_000_000)
    expect(clean.dmg).toBe(1_000_000)
    expect(clean.best).toBe(1_000_000)
    expect(clean.hits).toBe(1_000_000)
    expect(clean.shells).toEqual({ shell: { shots: 1_000_000, hits: 2, dmg: 1_000_000 } })
  })

  it('drops shells with a bad id and cleans the tallies of the rest', () => {
    const clean = cleanShooting({
      shells: {
        shell: { shots: 3, hits: -1, dmg: 'lots' }, Nuke: { shots: 1, hits: 1, dmg: 1 }, 'a b': { shots: 1 }, '': { shots: 1 },
        abcdefghijklm: { shots: 1 }, abcdefghijkl: { shots: 2 }, n1: { shots: 1 }, mud: null, smoke: 'thick', nuke: [1, 2, 3],
      },
    })
    expect(clean.shells).toEqual({
      shell: { shots: 3, hits: 0, dmg: 0 }, abcdefghijkl: { shots: 2, hits: 0, dmg: 0 },
      mud: { shots: 0, hits: 0, dmg: 0 }, smoke: { shots: 0, hits: 0, dmg: 0 }, nuke: { shots: 0, hits: 0, dmg: 0 },
    })
    expect(cleanShooting({ shells: 'none' }).shells).toEqual({})
    expect(cleanShooting({ shells: null }).shells).toEqual({})
  })

  it('keeps at most 30 shells', () => {
    const shells: Record<string, unknown> = {}
    for (let i = 0; i < 60; i++) shells['s' + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26))] = { shots: 1, hits: 0, dmg: 0 }
    expect(Object.keys(cleanShooting({ shells }).shells)).toHaveLength(30)
  })

  it('is not fooled by a __proto__ key', () => {
    const raw = JSON.parse('{"shots": 3, "__proto__": {"hits": 9, "polluted": 1}, "shells": {"__proto__": {"shots": 9, "hits": 9, "dmg": 9}, "shell": {"shots": 1, "__proto__": {"hits": 5}}}}')
    const clean = cleanShooting(raw)
    expect(clean).toEqual({ ...emptyShooting(), shots: 3, shells: { shell: { shots: 1, hits: 0, dmg: 0 } } })
    expect(Object.getPrototypeOf(clean)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(clean.shells)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(clean.shells.shell)).toBe(Object.prototype)
    expect(Object.keys(clean.shells)).toEqual(['shell'])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('does not read counters off the prototype', () => {
    const sneaky = Object.create({ shots: 40, hits: 40, shells: { shell: { shots: 4, hits: 4, dmg: 4 } } })
    expect(cleanShooting(sneaky)).toEqual(emptyShooting())
    const bare = Object.create(null)
    bare.shots = 2
    bare.shells = Object.create(null)
    bare.shells.shell = Object.create(null)
    bare.shells.shell.shots = 2
    expect(cleanShooting(bare)).toEqual({ ...emptyShooting(), shots: 2, shells: { shell: { shots: 2, hits: 0, dmg: 0 } } })
  })

  it('keeps a shell called constructor as a plain own tally', () => {
    const clean = cleanShooting({ shells: { constructor: { shots: 2, hits: 1, dmg: 5 } } })
    expect(Object.hasOwn(clean.shells, 'constructor')).toBe(true)
    expect(clean.shells['constructor']).toEqual({ shots: 2, hits: 1, dmg: 5 })
    expect(cleanShooting({ shells: {} }).shells).toEqual({})
    expect(Object.keys(cleanShooting({ constructor: 5 }))).toEqual(Object.keys(emptyShooting()))
  })

  it('never throws', () => {
    const trap = new Proxy({}, { get() { throw new Error('no') }, ownKeys() { throw new Error('no') }, getOwnPropertyDescriptor() { throw new Error('no') } })
    expect(() => cleanShooting(trap)).not.toThrow()
    expect(cleanShooting(trap)).toEqual(emptyShooting())
    expect(() => cleanShooting({ get shots() { throw new Error('no') } })).not.toThrow()
  })
})

describe('keeping a match in the record', () => {
  const played = (shots: number, hits: number): Shooting => ({ ...emptyShooting(), shots, hits, dmg: hits * 10, shells: { slug: { shots, hits, dmg: hits * 10 } } })
  it('adds it to the lifetime total and to the recent list, and grades the recent list', () => {
    const one = keepShooting(null, null, played(60, 30))
    expect(one.total.shots).toBe(60)
    expect(one.recent.length).toBe(1)
    expect(one.recentShots).toBe(60)
    expect(one.grade).toBe(grade(played(60, 30)).score)
    const two = keepShooting(one.total, one.recent, played(40, 40))
    expect(two.total.shots).toBe(100)
    expect(two.total.hits).toBe(70)
    expect(two.recent.length).toBe(2)
    expect(two.recentShots).toBe(100)
  })
  it('lets old matches fall out of the grade but never out of the total', () => {
    let kept = keepShooting(null, null, played(150, 0))
    kept = keepShooting(kept.total, kept.recent, played(150, 150))
    expect(kept.total.shots).toBe(300)
    expect(kept.recentShots).toBe(150)
    expect(kept.grade).toBe(grade(played(150, 150)).score)
  })
  it('leaves the record as it was for a match with no shooting in it, and survives rubbish', () => {
    const one = keepShooting(null, null, played(10, 5))
    const same = keepShooting(one.total, one.recent, emptyShooting())
    expect(same.total).toEqual(one.total)
    expect(same.recent.length).toBe(1)
    const junk = keepShooting('nonsense', { not: 'a list' }, 42)
    expect(junk.total.shots).toBe(0)
    expect(junk.recent).toEqual([])
    expect(junk.grade).toBe(0)
  })
})
