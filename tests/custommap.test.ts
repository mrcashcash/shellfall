import { describe, expect, it } from 'vitest'
import { MAP_CHARS, brush, decodeMap, encodeMap } from '../src/shared/custommap'
import { SYSTEM, apply, createMatch, publicView } from '../src/shared/match'
import { flatTerrain, generateTerrain, heightAt } from '../src/shared/terrain'
import { makeRng } from '../src/shared/rng'

const T0 = 1_000_000
function room() {
  const m = createMatch('ABCDE', 77)
  for (const id of ['a', 'b']) apply(m, SYSTEM, { a: 'join', id, name: id }, T0)
  return m
}

describe('custom maps', () => {
  it('packs a ground into text and back, to within a step', () => {
    const t = generateTerrain(makeRng(4), 'peaks')
    const text = encodeMap(t.h)
    expect(text.length).toBe(MAP_CHARS)
    const back = decodeMap(text)!
    let worst = 0
    for (let i = 0; i < t.h.length; i++) worst = Math.max(worst, Math.abs(back[i] - t.h[i]))
    expect(worst).toBeLessThan(0.2)
  })
  it('refuses text that is not a whole map', () => {
    expect(decodeMap('')).toBeNull()
    expect(decodeMap('hello')).toBeNull()
    expect(decodeMap(encodeMap(flatTerrain(10).h).slice(4))).toBeNull()
    expect(decodeMap('!'.repeat(MAP_CHARS))).toBeNull()
    expect(decodeMap(42 as never)).toBeNull()
  })
  it('plays a round on the host\'s own ground', () => {
    const m = room(), mine = flatTerrain(30)
    expect(apply(m, 'a', { a: 'map', data: encodeMap(mine.h) }, T0).some(e => e.e === 'reject')).toBe(false)
    expect(m.config.custom).toBe(true)
    apply(m, 'a', { a: 'start' }, T0)
    // far from every tank the ground is as drawn
    expect(heightAt(m.world!.terrain, 0, 0)).toBeCloseTo(30, 0)
    expect(heightAt(m.world!.terrain, 120, 120)).toBeCloseTo(30, 0)
  })
  it('keeps the map out of what is sent round the room', () => {
    const m = room()
    apply(m, 'a', { a: 'map', data: encodeMap(flatTerrain(30).h) }, T0)
    expect(JSON.stringify(publicView(m, T0, false)).length).toBeLessThan(6000)
  })
  it('only lets the host set it, only in the lobby, and can take it off again', () => {
    const m = room(), text = encodeMap(flatTerrain(30).h)
    expect(apply(m, 'b', { a: 'map', data: text }, T0).some(e => e.e === 'reject')).toBe(true)
    expect(apply(m, 'a', { a: 'map', data: 'junk' }, T0).some(e => e.e === 'reject')).toBe(true)
    apply(m, 'a', { a: 'map', data: text }, T0)
    apply(m, 'a', { a: 'map', data: null }, T0)
    expect(m.config.custom).toBe(false)
    apply(m, 'a', { a: 'start' }, T0)
    expect(apply(m, 'a', { a: 'map', data: text }, T0).some(e => e.e === 'reject')).toBe(true)
  })
  it('gives each round the map afresh, craters and all forgotten', () => {
    const m = room()
    apply(m, 'a', { a: 'map', data: encodeMap(flatTerrain(30).h) }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    m.world!.terrain.h.fill(5)
    expect(heightAt(decodeTerrain(m), 0, 0)).toBeCloseTo(30, 0)
  })
})

function decodeTerrain(m: ReturnType<typeof room>) {
  return { ...flatTerrain(0), h: decodeMap(m.customMap!)! }
}

describe('map brushes', () => {
  it('raises a soft hill and leaves far ground alone', () => {
    const t = flatTerrain(10)
    brush(t, 'raise', 0, 0, 12, 4)
    expect(heightAt(t, 0, 0)).toBeGreaterThan(13)
    expect(heightAt(t, 8, 0)).toBeGreaterThan(10)
    expect(heightAt(t, 8, 0)).toBeLessThan(heightAt(t, 0, 0))
    expect(heightAt(t, 30, 0)).toBe(10)
  })
  it('lowers, but never through the floor, and raises never through the roof', () => {
    const t = flatTerrain(3)
    for (let i = 0; i < 50; i++) brush(t, 'lower', 0, 0, 10, 4)
    expect(heightAt(t, 0, 0)).toBeGreaterThanOrEqual(1)
    for (let i = 0; i < 200; i++) brush(t, 'raise', 0, 0, 10, 4)
    expect(heightAt(t, 0, 0)).toBeLessThanOrEqual(90)
  })
  it('flattens toward the height under the brush centre', () => {
    const t = flatTerrain(10)
    brush(t, 'raise', 20, 0, 8, 10)
    const peak = heightAt(t, 20, 0)
    for (let i = 0; i < 30; i++) brush(t, 'flatten', 20, 0, 14, 4, peak)
    expect(heightAt(t, 28, 0)).toBeCloseTo(peak, 0)
  })
  it('smooths a spike down', () => {
    const t = flatTerrain(10)
    brush(t, 'raise', 0, 0, 4, 20)
    const before = heightAt(t, 0, 0)
    for (let i = 0; i < 10; i++) brush(t, 'smooth', 0, 0, 12, 4)
    expect(heightAt(t, 0, 0)).toBeLessThan(before - 3)
  })
  it('reports the patch it touched', () => {
    const p = brush(flatTerrain(10), 'raise', 0, 0, 10, 2)
    expect(p.w * p.d).toBe(p.h.length)
    expect(p.w).toBeGreaterThan(5)
  })
})

describe('the room and drawn maps', () => {
  it('takes the long map message from the host, and still refuses other long messages', async () => {
    const { RoomCore } = await import('../src/server/core')
    let saved: { match: ReturnType<typeof createMatch> } | null = null
    const io = { send: () => {}, broadcast: () => {}, setAlarm: () => {}, save: (s: never) => { saved = s } }
    const core = new RoomCore(io as never, { match: createMatch('ABCDE', 42), emptySince: T0 })
    core.hello('a', 'Ann', T0)
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'map', data: encodeMap(flatTerrain(30).h) } }), T0)
    expect(saved!.match.config.custom).toBe(true)
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'config', config: { rounds: 9 } }, pad: 'x'.repeat(3000) }), T0 + 5000)
    expect(saved!.match.config.rounds).not.toBe(9)
    core.receive('a', JSON.stringify({ t: 'chat', text: 'x'.repeat(3000) }), T0 + 9000)
    expect(saved!.match.config.custom).toBe(true)
  })
})

describe('shared maps', () => {
  it('keeps a few maps per person, dropping only that person\'s oldest', async () => {
    const { admitMap, MAPS_EACH } = await import('../src/shared/custommap')
    let index: { code: string; owner: string; at: number }[] = [{ code: 'OTHER', owner: 'bob', at: 1 }]
    const dropped: string[] = []
    for (let i = 0; i < MAPS_EACH + 2; i++) { const r = admitMap(index, 'ann', 'A' + i, 10 + i); index = r.index; dropped.push(...r.dropped) }
    expect(dropped).toEqual(['A0', 'A1'])
    expect(index.filter(m => m.owner === 'ann').length).toBe(MAPS_EACH)
    expect(index.some(m => m.code === 'OTHER')).toBe(true)
  })
  it('refuses a new map when the store is full of other people\'s, rather than deleting theirs', async () => {
    const { admitMap } = await import('../src/shared/custommap')
    const full = Array.from({ length: 4 }, (_, i) => ({ code: 'C' + i, owner: 'o' + i, at: i }))
    expect(admitMap(full, 'ann', 'NEW', 99, 4)).toEqual({ index: full, dropped: [], refused: true })
  })
})

describe('rate limits', () => {
  it('allows so many in a window, then refuses until old ones age out', async () => {
    const { hit } = await import('../src/shared/limit')
    let times: number[] = []
    for (let i = 0; i < 3; i++) { const r = hit(times, 1000 + i, 3, 60_000); expect(r.ok).toBe(true); times = r.times }
    expect(hit(times, 2000, 3, 60_000).ok).toBe(false)
    expect(hit(times, 1000 + 60_001, 3, 60_000).ok).toBe(true)
  })
})

describe('limits that cannot be dodged or jammed', () => {
  it('counts a whole IPv6 /64 as one address, and an IPv4 address as itself', async () => {
    const { netKey } = await import('../src/shared/limit')
    expect(netKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(netKey('2001:db8:1:2::1'))
    expect(netKey('2001:db8:1:2::1')).toBe('2001:db8:1:2')
    expect(netKey('2001:db8::2:0:0:0:9')).toBe('2001:db8:0:2')
    expect(netKey('::1')).toBe('0:0:0:0')
    expect(netKey('2001:db8:1:3::1')).not.toBe(netKey('2001:db8:1:2::1'))
    expect(netKey('203.0.113.7')).toBe('203.0.113.7')
    expect(netKey('')).toBe('unknown')
  })
  it('forgets keys whose hits have aged out, and under pressure the stalest keys, never everyone at once', async () => {
    const { prune } = await import('../src/shared/limit')
    const hits = new Map<string, number[]>([['old', [1]], ['a', [5000]], ['b', [6000]], ['c', [7000]]])
    prune(hits, 7000, 3000, 10)
    expect([...hits.keys()]).toEqual(['a', 'b', 'c'])
    prune(hits, 7000, 3000, 2)
    expect([...hits.keys()]).toEqual(['b', 'c'])
  })
  it('lets old shared maps lapse, so a full store recovers', async () => {
    const { admitMap, MAP_LIFE_MS } = await import('../src/shared/custommap')
    const full = Array.from({ length: 4 }, (_, i) => ({ code: 'C' + i, owner: 'o' + i, at: i }))
    const r = admitMap(full, 'ann', 'NEW', MAP_LIFE_MS + 2, 4)
    expect(r.refused).toBeFalsy()
    expect(r.dropped).toEqual(['C0', 'C1'])
    expect(r.index.map(m => m.code)).toEqual(['C2', 'C3', 'NEW'])
  })
})

describe('map expiry in small steps', () => {
  it('drops only so many lapsed maps at a time, leaving the rest for later uploads', async () => {
    const { admitMap, MAP_LIFE_MS, LAPSE_BATCH } = await import('../src/shared/custommap')
    const old = Array.from({ length: LAPSE_BATCH + 40 }, (_, i) => ({ code: 'C' + i, owner: 'o' + i, at: i }))
    const r = admitMap(old, 'ann', 'NEW', MAP_LIFE_MS + 5000)
    expect(r.dropped.length).toBe(LAPSE_BATCH)
    expect(r.dropped[0]).toBe('C0')
    expect(r.index.length).toBe(41)
    expect(LAPSE_BATCH).toBeLessThanOrEqual(100)
  })
})

describe('connections are charged to the address they come from', () => {
  it('refuses only the address that is over its share, and everyone once the room is full', async () => {
    const { mayConnect } = await import('../src/shared/limit')
    const held = [...Array(4).fill('a'), 'b']
    expect(mayConnect(held, 'a', 4, 10)).toBe(false)
    expect(mayConnect(held, 'b', 4, 10)).toBe(true)
    expect(mayConnect(held, 'c', 4, 10)).toBe(true)
    expect(mayConnect(held, 'c', 4, 5)).toBe(false)
  })
})

describe('community maps', () => {
  const base = { owner: 'o', at: 1 }
  it('shows only maps their makers chose to list, and hides one that enough people reported', async () => {
    const { publicMaps, REPORTS_TO_HIDE } = await import('../src/shared/custommap')
    const index = [
      { ...base, code: 'PRIVATE1' },
      { ...base, code: 'LISTED01', name: 'Twin peaks', likes: 2, at: 5 },
      { ...base, code: 'REPORTED', name: 'Bad one', reports: REPORTS_TO_HIDE },
      { ...base, code: 'LISTED02', name: 'Bowl', likes: 9, at: 3 },
    ]
    expect(publicMaps(index, 'new').map(m => m.code)).toEqual(['LISTED01', 'LISTED02'])
    expect(publicMaps(index, 'liked').map(m => m.code)).toEqual(['LISTED02', 'LISTED01'])
    expect(publicMaps(index, 'new')[0]).toEqual({ code: 'LISTED01', name: 'Twin peaks', likes: 2, at: 5 })
  })
  it('needs more reports to hide a map that many people like', async () => {
    const { publicMaps } = await import('../src/shared/custommap')
    const loved = { owner: 'o', at: 1, code: 'LOVED001', name: 'Loved', likes: 20 }
    expect(publicMaps([{ ...loved, reports: 3 }], 'new').length).toBe(1)
    expect(publicMaps([{ ...loved, reports: 9 }], 'new').length).toBe(1)
    expect(publicMaps([{ ...loved, reports: 10 }], 'new').length).toBe(0)
  })
  it('counts one vote a person, however often they press', async () => {
    const { vote } = await import('../src/shared/custommap')
    const a = vote([], 'ann')
    expect(a).toEqual({ voters: ['ann'], added: true })
    expect(vote(a.voters, 'ann')).toEqual({ voters: ['ann'], added: false })
    expect(vote(a.voters, 'bob').voters).toEqual(['ann', 'bob'])
  })
  it('stops counting when the list of voters is full, rather than growing for ever', async () => {
    const { vote } = await import('../src/shared/custommap')
    expect(vote(['a', 'b'], 'c', 2)).toEqual({ voters: ['a', 'b'], added: false })
  })
  it('keeps a map name short and plain, and refuses one with nothing in it', async () => {
    const { mapName } = await import('../src/shared/custommap')
    expect(mapName('  Twin   peaks!! <b> ')).toBe('Twin peaks b')
    expect(mapName('x'.repeat(80))!.length).toBe(24)
    expect(mapName('   ')).toBeNull()
    expect(mapName(42)).toBeNull()
  })
})

describe('looking after the shared maps', () => {
  const map = (code: string, more = {}) => ({ code, owner: 'o', at: 1, name: 'N ' + code, ...more })
  it('lists the reported maps, those already hidden first, then by reports', async () => {
    const { reportedMaps } = await import('../src/shared/custommap')
    const list = reportedMaps([map('QUIET', {}), map('ONCE', { reports: 1 }), map('LOVED', { reports: 4, likes: 40 }), map('GONE', { reports: 3 })])
    expect(list.map(m => [m.code, m.hidden])).toEqual([['GONE', true], ['LOVED', false], ['ONCE', false]])
    expect(JSON.stringify(list)).not.toContain('owner')
  })
  it('puts a cleared map back on the list, and only fresh reports can hide it again', async () => {
    const { clearReports, publicMaps, reportedMaps } = await import('../src/shared/custommap')
    const index = clearReports([map('GONE', { reports: 3 }), map('OTHER', { reports: 1 })], 'GONE')
    expect(publicMaps(index, 'new').map(m => m.code)).toContain('GONE')
    expect(reportedMaps(index).map(m => m.code)).toEqual(['OTHER'])
    const more = (n: number) => index.map(m => (m.code === 'GONE' ? { ...m, reports: 3 + n } : m))
    expect(publicMaps(more(2), 'new').map(m => m.code)).toContain('GONE')
    expect(publicMaps(more(3), 'new').map(m => m.code)).not.toContain('GONE')
  })
})
