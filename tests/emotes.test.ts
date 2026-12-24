import { beforeEach, describe, expect, it } from 'vitest'
import { createMatch } from '../src/shared/match'
import { EMOTES, EMOTE_GAP_MS, type ClientMsg, type ServerMsg } from '../src/shared/protocol'
import { RoomCore, type Saved } from '../src/server/core'

let sent: { to: string; msg: ServerMsg }[]
let core: RoomCore
let now: number

const transport = {
  send: (to: string, msg: ServerMsg) => { sent.push({ to, msg }) },
  broadcast: (msg: ServerMsg) => { sent.push({ to: '*', msg }) },
  setAlarm: (_at: number | null) => {},
  save: (_s: Saved | null) => {},
}
const say = (id: string, msg: unknown) => core.receive(id, JSON.stringify(msg), now)
const emotes = () => sent.filter(s => s.msg.t === 'emote')

beforeEach(() => {
  sent = []; now = 1_000_000
  core = new RoomCore(transport, { match: createMatch('ABCDE', 42), emptySince: now })
  core.hello('a', 'Ann', now)
  core.hello('b', 'Bob', now)
  sent = []
})

describe('emotes', () => {
  it('has six emotes', () => {
    expect(Object.keys(EMOTES)).toHaveLength(6)
    expect(EMOTE_GAP_MS).toBe(3000)
  })
  it("broadcasts a player's emote to the room with their id", () => {
    say('a', { t: 'emote', emote: 'cheer' } satisfies ClientMsg)
    expect(sent).toEqual([{ to: '*', msg: { t: 'emote', from: 'a', emote: 'cheer' } }])
  })
  it('drops an unknown emote id', () => {
    say('a', { t: 'emote', emote: 'nope' })
    say('a', { t: 'emote', emote: 'toString' })
    say('a', { t: 'emote', emote: 7 })
    say('a', { t: 'emote' })
    expect(sent).toEqual([])
    // a dropped one does not start the wait
    say('a', { t: 'emote', emote: 'wow' })
    expect(emotes()).toHaveLength(1)
  })
  it('drops a second emote within three seconds and lets one through after', () => {
    say('a', { t: 'emote', emote: 'cheer' })
    now += 2999
    say('a', { t: 'emote', emote: 'laugh' })
    expect(emotes()).toHaveLength(1)
    // the limit is per player
    say('b', { t: 'emote', emote: 'salute' })
    expect(emotes()).toHaveLength(2)
    now += 1
    say('a', { t: 'emote', emote: 'laugh' })
    expect(emotes()).toHaveLength(3)
    expect(emotes()[2].msg).toEqual({ t: 'emote', from: 'a', emote: 'laugh' })
  })
  it('drops an emote from someone who is not a player in the room', () => {
    say('a', { t: 'act', action: { a: 'start' } })
    core.hello('z', 'Zed', now) // the match is on, so z only watches
    expect(core.match.players.some(p => p.id === 'z')).toBe(false)
    sent = []
    say('z', { t: 'emote', emote: 'cheer' })
    say('stranger', { t: 'emote', emote: 'cheer' })
    expect(sent).toEqual([])
  })
  it('keeps emotes out of the saved match', () => {
    say('a', { t: 'emote', emote: 'cheer' })
    expect(JSON.stringify(core.match)).not.toContain('cheer')
  })
})
