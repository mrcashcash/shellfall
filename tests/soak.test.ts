import { describe, expect, it } from 'vitest'
import { MAPS, MODES, createMatch, type Action, type Mode } from '../src/shared/match'
import type { ServerMsg } from '../src/shared/protocol'
import type { MapId } from '../src/shared/types'
import { RoomCore } from '../src/server/core'

const HOST = 'a1b2c3d4e5f60718'

/** One person hosts seven bots and lets the clock run: a full room played to its end by the room itself. */
function play(seed: number, map: MapId, mode: Mode): { phase: string; steps: number; shots: number; bad: string[] } {
  let now = 1_700_000_000_000, alarm: number | null = null
  const core = new RoomCore({
    send: (_to: string, _msg: ServerMsg) => {}, broadcast: () => {},
    setAlarm: at => { alarm = at }, save: () => {},
  }, { match: createMatch('SOAKS', seed), emptySince: now })
  const say = (action: Action) => core.receive(HOST, JSON.stringify({ t: 'act', action }), now)
  core.hello(HOST, 'Host', now)
  say({ a: 'config', config: { rounds: 3, turnSecs: 15, map, mode } })
  for (let i = 0; i < 7; i++) say({ a: 'addBot', skill: ((i % 3) + 1) as 1 | 2 | 3 })
  say({ a: 'start' })
  const bad: string[] = []
  let steps = 0
  for (; steps < 6000 && core.match.phase !== 'over'; steps++) {
    if (core.match.phase === 'shop') { now += 700; say({ a: 'ready' }) }
    else if (alarm === null) { bad.push('the room stopped setting its clock'); break }
    else { now = alarm; core.alarm(now) }
    // nothing in the world may stop being a number
    for (const t of core.match.world?.tanks ?? []) for (const [k, n] of [['x', t.pos.x], ['y', t.pos.y], ['z', t.pos.z], ['hull', t.hp]] as const) if (!Number.isFinite(n)) bad.push(`tank ${t.id} has ${k} = ${n}`)
    if (bad.length) break
  }
  for (const p of core.match.players) if (!Number.isFinite(p.score) || !Number.isFinite(p.money)) bad.push(`${p.name} ended with score ${p.score} and money ${p.money}`)
  return { phase: core.match.phase, steps, shots: core.match.players.reduce((a, p) => a + (p.stats?.shots ?? 0), 0), bad }
}

describe('a full room of eight, played to the end', () => {
  // the range is one person alone with targets, so it has no room of eight to fill
  const modes = MODES.filter(m => m !== 'range')
  for (const map of MAPS) for (const mode of modes) {
    it(`finishes ${mode} on ${map} with every number still a number`, () => {
      const seed = 9000 + MAPS.indexOf(map) * 31 + modes.indexOf(mode) * 7
      const got = play(seed, map, mode)
      expect(got.bad).toEqual([])
      expect(got.phase).toBe('over')
      // a real match: the bots took their turns, they did not simply run out the clock
      expect(got.shots).toBeGreaterThan(20)
    }, 60_000)
  }
})
