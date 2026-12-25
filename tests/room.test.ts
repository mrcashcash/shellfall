import { beforeEach, describe, expect, it } from 'vitest'
import { SYSTEM, apply, createMatch, currentPlayerId, type Effect } from '../src/shared/match'
import { isFinisher } from '../src/shared/finish'
import type { Aim } from '../src/shared/types'
import { flatWorld } from './helpers'
import { CHECK_MS, FILL_WAIT, FULL_WAIT, MIN_WAIT, SEAT_GRACE } from '../src/shared/queue'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'
import { EMPTY_ROOM_MS, RELIST_MS, RoomCore, buildMatchReplay, publicName, type Listing, type Saved } from '../src/server/core'
import { runMatchReplay } from '../src/shared/replay'

let sent: { to: string; msg: ServerMsg }[]
let alarm: number | null
let saved: Saved | null | undefined
let core: RoomCore
let now: number

const transport = {
  send: (to: string, msg: ServerMsg) => { sent.push({ to, msg }) },
  broadcast: (msg: ServerMsg) => { sent.push({ to: '*', msg }) },
  setAlarm: (at: number | null) => { alarm = at },
  save: (s: Saved | null) => { saved = s },
}
const say = (id: string, msg: ClientMsg) => core.receive(id, JSON.stringify(msg), now)
const last = <T extends ServerMsg['t']>(t: T, to?: string) =>
  [...sent].reverse().find(s => s.msg.t === t && (!to || s.to === to))?.msg as Extract<ServerMsg, { t: T }> | undefined
/** Fires the alarm repeatedly until the clock reaches `until`. */
function runTo(until: number) {
  for (let guard = 0; guard < 500 && alarm !== null && alarm <= until; guard++) {
    now = Math.max(now, alarm)
    core.alarm(now)
  }
  now = until
}

beforeEach(() => {
  sent = []; alarm = null; saved = undefined; now = 1_000_000
  core = new RoomCore(transport, { match: createMatch('ABCDE', 42), emptySince: now })
})

function twoInGame() {
  core.hello('a', 'Ann', now)
  core.hello('b', 'Bob', now)
  say('a', { t: 'act', action: { a: 'start' } })
  sent = []
}

/** Ann against one bot on flat calm ground, Ann on her last point of hull: the bot's turn comes and its shot lands on her. */
function botKnocksOutAnn(serious: boolean): Extract<Effect, { e: 'shot' }> {
  core.hello('a', 'Ann', now)
  say('a', { t: 'act', action: { a: 'addBot', skill: 2 } })
  if (serious) say('a', { t: 'act', action: { a: 'config', config: { fun: false } } })
  say('a', { t: 'act', action: { a: 'start' } })
  const m = core.match, bot = m.players[1].id
  if (currentPlayerId(m) !== bot) runTo(now + 40_000) // let Ann's turn lapse
  expect(currentPlayerId(m)).toBe(bot)
  const began = now
  runTo(began + 600) // the bot has shown its aim
  m.world = flatWorld([bot, 0, 0], ['a', 40, 0])
  m.world.tanks[1].hp = 1
  let aim: Aim | undefined
  for (let power = 10; power <= 100 && !aim; power++) {
    const trial = structuredClone(m), tryAim: Aim = { weapon: 'slug', power, elevation: 45, heading: 0 }
    apply(trial, bot, { a: 'fire', aim: tryAim }, now)
    if (!trial.world!.tanks[1].alive && trial.world!.tanks[0].alive) aim = tryAim
  }
  expect(aim).toBeDefined()
  // the shot it has in mind is the one that lands
  ;(core as unknown as { planned: { turn: number; aim: Aim } }).planned = { turn: m.turnEndsAt, aim: aim! }
  sent = []
  runTo(began + 1500)
  const shot = sent.map(s => s.msg).find(msg => msg.t === 'fx' && msg.effect.e === 'shot') as Extract<ServerMsg, { t: 'fx' }>
  expect(shot.effect).toMatchObject({ e: 'shot', shooter: bot })
  return shot.effect as Extract<Effect, { e: 'shot' }>
}

describe('room', () => {
  it('welcomes players with the full view and makes the first one host', () => {
    core.hello('a', 'Ann', now)
    core.hello('b', 'Bob', now)
    const wa = sent.find(s => s.to === 'a' && s.msg.t === 'welcome')!.msg as Extract<ServerMsg, { t: 'welcome' }>
    expect(wa.you).toBe('a')
    expect(last('welcome', 'b')!.view.players.map(p => p.name)).toEqual(['Ann', 'Bob'])
    expect(core.match.hostId).toBe('a')
    expect(last('state', '*')!.view.players).toHaveLength(2)
    expect(saved!.match.players).toHaveLength(2)
  })
  it('sends terrain when a round starts and to anyone who joins late', () => {
    core.hello('a', 'Ann', now)
    core.hello('b', 'Bob', now)
    say('a', { t: 'act', action: { a: 'start' } })
    expect(last('state', '*')!.view.terrain).toHaveLength(129 * 129)
    core.hello('z', 'Zed', now)
    expect(last('welcome', 'z')!.view.terrain).toHaveLength(129 * 129)
    expect(core.match.players).toHaveLength(2) // z only watches
  })
  it('broadcasts a shot, then the next turn once it has played out', () => {
    twoInGame()
    const me = currentPlayerId(core.match)!
    say(me, { t: 'act', action: { a: 'fire', aim: { weapon: 'slug', power: 20, elevation: 45, heading: 0 } } })
    const fx = last('fx', '*')!
    expect(fx.effect.e).toBe('shot')
    expect(last('state', '*')).toBeUndefined()
    expect(alarm).toBe(core.match.turnEndsAt)
    runTo(alarm!)
    const st = last('state', '*')!
    expect(st.view.phase).toBe('playing')
    expect(st.view.turn).not.toBe(me)
    expect(st.view.terrain).toBeUndefined()
  })
  it('tells only the sender when their action is refused', () => {
    twoInGame()
    const other = core.match.order.find(i => i !== currentPlayerId(core.match))!
    say(other, { t: 'act', action: { a: 'fire', aim: { weapon: 'slug', power: 20, elevation: 45, heading: 0 } } })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: other, msg: { t: 'error' } })
  })
  it('refuses room-only actions from a client', () => {
    twoInGame()
    say('b', { t: 'act', action: { a: 'timeout' } })
    say('b', { t: 'act', action: { a: 'join', id: 'evil', name: 'x' } })
    expect(core.match.players).toHaveLength(2)
    expect(sent.every(s => s.msg.t === 'error')).toBe(true)
  })
  it('holds the turn for a short grace when the player to move disconnects, then passes it', () => {
    twoInGame()
    const me = currentPlayerId(core.match)!
    core.close(me, now)
    expect(currentPlayerId(core.match)).toBe(me)
    expect(alarm).toBe(now + 12_000)
    runTo(now + 12_000)
    expect(currentPlayerId(core.match)).not.toBe(me)
  })
  it('passes the turn when a connected player lets the clock run out', () => {
    twoInGame()
    const me = currentPlayerId(core.match)!
    expect(alarm).toBe(now + 40_000)
    runTo(now + 40_000)
    expect(currentPlayerId(core.match)).not.toBe(me)
    expect(last('state', '*')!.view.turn).not.toBe(me)
  })
  it('gives a returning player their seat and money back', () => {
    twoInGame()
    core.match.players[1].money = 777
    core.close('b', now)
    expect(core.match.players[1].connected).toBe(false)
    core.hello('b', 'Bob again', now)
    const w = last('welcome', 'b')!
    expect(w.you).toBe('b')
    expect(w.view.players[1]).toMatchObject({ id: 'b', money: 777, connected: true, name: 'Bob' })
  })
  it('hands host to the other human when the host drops in the lobby', () => {
    core.hello('a', 'Ann', now)
    core.hello('b', 'Bob', now)
    core.close('a', now)
    expect(core.match.hostId).toBe('b')
  })
  it('lets a bot take its own turn a moment after it begins', () => {
    core.hello('a', 'Ann', now)
    say('a', { t: 'act', action: { a: 'addBot', skill: 2 } })
    say('a', { t: 'act', action: { a: 'start' } })
    const bot = core.match.players[1].id
    if (currentPlayerId(core.match) !== bot) runTo(now + 40_000) // let Ann's turn lapse
    expect(currentPlayerId(core.match)).toBe(bot)
    sent = []
    // it swings its gun onto the target first, then fires
    const began = now
    expect(alarm).toBe(began + 600)
    runTo(began + 600)
    expect(last('fx', '*')!.effect).toMatchObject({ e: 'aim', id: bot })
    expect(alarm).toBe(began + 1500)
    runTo(began + 1500)
    const fx = last('fx', '*')!
    expect(fx.effect).toMatchObject({ e: 'shot', shooter: bot })
  })
  it('has a bot arm a finisher, which shows when it knocks out a person', () => {
    const shot = botKnocksOutAnn(false)
    expect(shot.finish).toMatchObject({ tank: 'a' })
    expect(isFinisher(shot.finish!.kind)).toBe(true)
    expect(shot.finish!.t).toBe((shot.events.find(e => e.k === 'death') as { t: number }).t)
  })
  it('shows no finisher for a bot in a Serious room', () => {
    const shot = botKnocksOutAnn(true)
    expect(shot.events.some(e => e.k === 'death' && e.tank === 'a')).toBe(true)
    expect(shot.finish).toBeUndefined()
  })
  it('hurries the bots along once no human tank is left in the round', () => {
    core.hello('a', 'Ann', now)
    say('a', { t: 'act', action: { a: 'addBot', skill: 2 } })
    say('a', { t: 'act', action: { a: 'addBot', skill: 2 } })
    say('a', { t: 'act', action: { a: 'start' } })
    core.match.world!.tanks.find(t => t.id === 'a')!.alive = false
    runTo(now + 40_000) // whoever was to move, the next turn is a bot's
    const began = core.match.turnEndsAt - core.match.config.turnSecs * 1000
    expect(core.match.players.find(p => p.id === currentPlayerId(core.match))!.bot).toBeGreaterThan(0)
    expect(alarm).toBe(began + 150)
    runTo(began + 150)
    expect(alarm).toBe(began + 500)
  })
  it('plays a whole bot match by the clock alone while a human watches', () => {
    core.hello('a', 'Ann', now)
    say('a', { t: 'act', action: { a: 'config', config: { rounds: 3, turnSecs: 15 } } })
    for (let i = 0; i < 3; i++) say('a', { t: 'act', action: { a: 'addBot', skill: 3 } })
    say('a', { t: 'act', action: { a: 'start' } })
    for (let guard = 0; guard < 3000 && core.match.phase !== 'over'; guard++) {
      if (core.match.phase === 'shop') say('a', { t: 'act', action: { a: 'ready' } })
      else { now = alarm!; core.alarm(now) }
    }
    expect(core.match.phase).toBe('over')
    expect(alarm).toBeNull()
  })
  it('deletes itself after ten minutes with nobody connected', () => {
    twoInGame()
    core.close('a', now)
    core.close('b', now)
    expect(alarm).toBe(now + EMPTY_ROOM_MS)
    saved = undefined
    runTo(now + EMPTY_ROOM_MS)
    expect(saved).toBeNull()
    expect(alarm).toBeNull()
  })
  it('stays alive if someone comes back in time', () => {
    twoInGame()
    core.close('a', now)
    core.close('b', now)
    now += EMPTY_ROOM_MS - 1000
    core.hello('a', 'Ann', now)
    runTo(now + 5000)
    expect(saved).not.toBeNull()
    expect(core.match.players[0].connected).toBe(true)
  })
  it('keeps a player\'s turn, clock and kit when they drop and come back within the turn', () => {
    twoInGame()
    const who = core.match.order[core.match.turn], ends = core.match.turnEndsAt
    const kit = JSON.stringify(core.match.players.find(p => p.id === who)!.ammo)
    core.close(who, now)
    expect(core.match.players.find(p => p.id === who)!.connected).toBe(false)
    now += 5000
    core.hello(who, 'Back', now)
    expect(core.match.order[core.match.turn]).toBe(who)
    expect(core.match.turnEndsAt).toBe(ends)
    expect(JSON.stringify(core.match.players.find(p => p.id === who)!.ammo)).toBe(kit)
    // and the welcome they get back says it is their turn
    const w = last('welcome', who)!
    expect(w.view.turn).toBe(who)
  })
  it('relays chat, trimmed, and drops empty lines', () => {
    twoInGame()
    say('a', { t: 'chat', text: '  hello ' + 'x'.repeat(500) })
    const c = last('chat', '*')!
    expect(c.name).toBe('Ann')
    expect(c.text.startsWith('hello x')).toBe(true)
    expect(c.text.length).toBe(200)
    sent = []
    say('a', { t: 'chat', text: '   ' })
    expect(sent).toHaveLength(0)
  })
  it('sends a team line only to that team, and to everyone when there are no teams', () => {
    core.hello('a', 'Ann', now); core.hello('b', 'Bob', now); core.hello('c', 'Cy', now)
    say('a', { t: 'act', action: { a: 'config', config: { teams: true } } })
    const team = (id: string) => core.match.players.find(p => p.id === id)!.team
    const mates = ['a', 'b', 'c'].filter(id => team(id) === team('a'))
    sent = []
    say('a', { t: 'chat', text: 'flank left', team: true })
    const got = sent.filter(s => s.msg.t === 'chat')
    expect(got.map(s => s.to).sort()).toEqual(mates.sort())
    expect(got.every(s => s.msg.t === 'chat' && s.msg.team === true)).toBe(true)
    // someone only watching has no team to whisper to
    sent = []
    say('zz', { t: 'chat', text: 'psst', team: true })
    expect(sent.filter(s => s.msg.t === 'chat').map(s => s.to)).toEqual(['*'])
    say('a', { t: 'act', action: { a: 'config', config: { teams: false } } })
    sent = []
    say('a', { t: 'chat', text: 'hello all', team: true })
    expect(sent.filter(s => s.msg.t === 'chat').map(s => s.to)).toEqual(['*'])
  })
  it('judges a watcher\'s name as it will be shown: padding cannot push the bad part past the filter\'s view', () => {
    twoInGame()
    core.hello('w', 'Wendy', now)
    say('w', { t: 'act', action: { a: 'pick', target: 'a', name: '\u0001'.repeat(30) + 'www.spam.example' } })
    expect(Object.values(core.match.watchers ?? {}).map(k => k.name)).toEqual(['A player'])
  })
  it('keeps the dice as they are when a rematch is refused', () => {
    twoInGame()
    const m = core.match
    const dice = () => [m.seed, m.rngState, m.crateRng]
    const before = dice()
    say(m.hostId, { t: 'act', action: { a: 'rematch' } }) // the match is still on
    expect(dice()).toEqual(before)
    m.phase = 'over'
    say(m.players.find(p => p.id !== m.hostId)!.id, { t: 'act', action: { a: 'rematch' } }) // not the host
    expect(m.phase).toBe('over')
    expect(dice()).toEqual(before)
  })
  it('gives a rematch fresh randomness, so a published replay of one match says nothing about the next', () => {
    twoInGame()
    const m = core.match
    m.phase = 'over'
    const before = [m.seed, m.rngState, m.crateRng]
    m.bases = { a: { x: 1, z: 1 } }
    say(m.hostId, { t: 'act', action: { a: 'rematch' } })
    expect(m.phase).toBe('lobby')
    expect([m.seed, m.rngState, m.crateRng]).not.toEqual(before)
    expect(m.bases).toBeUndefined()
  })
  it('passes a watcher\'s name through the public-name filter before it is shown to the room', () => {
    twoInGame()
    core.hello('w', 'Wendy', now)
    say('w', { t: 'act', action: { a: 'pick', target: 'a', name: 'visit www.spam.example' } })
    expect(Object.values(core.match.watchers ?? {}).map(k => k.name)).toEqual(['A player'])
  })
  it('ignores junk, oversized messages and floods without throwing', () => {
    twoInGame()
    const before = JSON.stringify(core.match.players)
    core.receive('a', 'not json', now)
    core.receive('a', '{"t":"act"}', now)
    core.receive('a', '[1,2]', now)
    core.receive('a', new ArrayBuffer(8), now)
    core.receive('a', JSON.stringify({ t: 'chat', text: 'y'.repeat(5000) }), now)
    expect(sent.filter(s => s.msg.t !== 'error')).toHaveLength(0)
    for (let i = 0; i < 60; i++) say('a', { t: 'chat', text: 'spam ' + i })
    expect(sent.filter(s => s.msg.t === 'chat').length).toBeLessThanOrEqual(20)
    now += 1100
    say('a', { t: 'chat', text: 'later' })
    expect(last('chat', '*')!.text).toBe('later')
    expect(JSON.stringify(core.match.players)).toBe(before)
  })
  it('accepts only a well-formed hello as the first message', () => {
    expect(RoomCore.parseHello('nope')).toBeNull()
    expect(RoomCore.parseHello(JSON.stringify({ t: 'hello', token: 'short', name: 'A' }))).toBeNull()
    expect(RoomCore.parseHello(JSON.stringify({ t: 'chat', text: 'hi' }))).toBeNull()
    expect(RoomCore.parseHello(JSON.stringify({ t: 'hello', token: 'x'.repeat(32), name: 'A' }))).toEqual({ token: 'x'.repeat(32), name: 'A' })
  })
})

describe('public listing', () => {
  let listed: (Listing | null)[]
  beforeEach(() => {
    listed = []
    core = new RoomCore({ ...transport, list: l => { listed.push(l) } }, { match: createMatch('ABCDE', 42), emptySince: now })
    core.hello('a', 'Ann', now)
  })
  it('stays private until the host opens the room, then lists it with who is in it', () => {
    expect(listed.filter(Boolean)).toHaveLength(0)
    say('a', { t: 'act', action: { a: 'config', config: { open: true } } })
    expect(listed.at(-1)).toMatchObject({ code: 'ABCDE', host: 'Ann', players: 1, seats: 8, map: 'hills' })
    core.hello('b', 'Bob', now)
    expect(listed.at(-1)).toMatchObject({ players: 2 })
  })
  it('never lists a room a stranger could not take a seat in', () => {
    say('a', { t: 'act', action: { a: 'config', config: { open: true } } })
    expect(listed.at(-1)).not.toBeNull()
    say('a', { t: 'act', action: { a: 'config', config: { mode: 'range' } } })
    expect(listed.at(-1)).toBeNull()
    say('a', { t: 'act', action: { a: 'config', config: { mode: 'classic' } } })
    expect(listed.at(-1)).not.toBeNull()
    core.match.config.daily = '2026-12-24'
    say('a', { t: 'act', action: { a: 'config', config: { rounds: 3 } } })
    expect(listed.at(-1)).toBeNull()
    core.match.config.daily = null
    core.match.allow = ['a', 'b']
    say('a', { t: 'act', action: { a: 'config', config: { rounds: 5 } } })
    expect(listed.at(-1)).toBeNull()
  })
  it('counts people apart from bots, so bots cannot make a room look busy', () => {
    say('a', { t: 'act', action: { a: 'config', config: { open: true } } })
    for (let i = 0; i < 4; i++) say('a', { t: 'act', action: { a: 'addBot', skill: 1 } })
    expect(listed.at(-1)).toMatchObject({ players: 5, people: 1 })
  })
  it('takes the room off the list when the match starts or everyone leaves', () => {
    say('a', { t: 'act', action: { a: 'config', config: { open: true } } })
    core.hello('b', 'Bob', now)
    say('a', { t: 'act', action: { a: 'start' } })
    expect(listed.at(-1)).toBeNull()
    const n = listed.length
    say('a', { t: 'act', action: { a: 'fire', aim: { heading: 0, elevation: 45, power: 50, weapon: 'slug' } } })
    expect(listed).toHaveLength(n) // nothing new to say
  })
  it('does not list a room the host has left', () => {
    say('a', { t: 'act', action: { a: 'config', config: { open: true } } })
    core.close('a', now)
    expect(listed.at(-1)).toBeNull()
  })
})

describe('names on the public list', () => {
  it('shows an ordinary name as typed and replaces a rude one or a web address', () => {
    expect(publicName('Ann')).toBe('Ann')
    expect(publicName('Sh1t head')).toBe('A player')
    expect(publicName('FUCKER')).toBe('A player')
    expect(publicName('visit spam.com')).toBe('A player')
    expect(publicName('Scunthorpe Sam')).toBe('Scunthorpe Sam')
  })
})

describe('after the room has been asleep', () => {
  it('still takes a started room off the public list', () => {
    const listed: (Listing | null)[] = []
    const io = { ...transport, list: (l: Listing | null) => { listed.push(l) } }
    core = new RoomCore(io, { match: createMatch('ABCDE', 42), emptySince: now })
    core.hello('a', 'Ann', now)
    say('a', { t: 'act', action: { a: 'config', config: { open: true } } })
    core.hello('b', 'Bob', now)
    // the room is rebuilt from what was saved, as after hibernation
    core = new RoomCore(io, saved as Saved)
    listed.length = 0
    say('a', { t: 'act', action: { a: 'start' } })
    expect(listed.at(-1)).toBeNull()
    expect(listed.length).toBeGreaterThan(0)
  })
})

describe('votes at the end of a match, as the room sends them', () => {
  it('tells each voter their own vote, so that a second press does not undo the first', () => {
    twoInGame()
    const m = core.match
    m.phase = 'over'
    say('a', { t: 'act', action: { a: 'vote', map: 'canyon' } })
    expect(last('state', 'a')?.view.votes?.mine).toEqual({ map: 'canyon' })
    // the other player is told the count but not handed someone else's vote as their own
    expect(last('state', 'b')?.view.votes?.mine).toBeUndefined()
    expect(last('state', '*')?.view.votes?.maps.canyon).toBe(1)
  })

  it('gives the room new dice when the last vote starts the next match', () => {
    twoInGame()
    const m = core.match
    m.phase = 'over'
    const seed = m.seed
    say('a', { t: 'act', action: { a: 'vote', again: true } })
    expect(m.seed).toBe(seed)
    say('b', { t: 'act', action: { a: 'vote', again: true } })
    expect(m.phase).toBe('lobby')
    expect(m.seed).not.toBe(seed)
  })
})

describe('the time a finished match went into the books', () => {
  it('is kept by the room, so a replay kept later can be tied to that match', () => {
    const results: { at: number }[] = []
    core = new RoomCore({ ...transport, record: r => { results.push(r) } }, { match: createMatch('ABCDE', 42), emptySince: now })
    twoInGame()
    expect(core.resultAt).toBeNull()
    core.match.phase = 'over'
    say('a', { t: 'chat', text: 'gg' })
    core.alarm(now)
    expect(results).toHaveLength(1)
    expect(core.resultAt).toBe(results[0].at)
    // and it survives the room going to sleep
    expect(new RoomCore(transport, saved!).resultAt).toBe(results[0].at)
  })
})

describe('an open game', () => {
  let listed: (Listing | null)[]
  function table(id: string, ...names: string[]) {
    const match = createMatch('ABCDE', 42)
    apply(match, SYSTEM, { a: 'queue', id }, now)
    listed = []
    core = new RoomCore({ ...transport, list: l => { listed.push(l) } }, { match, emptySince: now })
    for (const n of names) core.hello(n[0].toLowerCase(), n, now)
  }
  it('asks who is there when the wait is over, and starts when both answer', () => {
    table('duel', 'Ann', 'Bob')
    expect(alarm).toBe(now + FULL_WAIT)
    runTo(now + FULL_WAIT)
    expect(core.match.check).toEqual({ until: now + CHECK_MS, here: [] })
    expect(last('state', '*')!.view.check).toBeDefined()
    expect(alarm).toBe(now + CHECK_MS)
    say('a', { t: 'act', action: { a: 'here' } })
    expect(core.match.phase).toBe('lobby')
    say('b', { t: 'act', action: { a: 'here' } })
    expect(core.match.phase).toBe('playing')
    expect(alarm).toBe(core.match.turnEndsAt)
  })
  it('starts without the one who did not answer when the roll-call runs out', () => {
    table('skirmish', 'Ann', 'Bob', 'Cy')
    runTo(now + MIN_WAIT)
    say('a', { t: 'act', action: { a: 'here' } })
    say('b', { t: 'act', action: { a: 'here' } })
    expect(core.match.phase).toBe('lobby')
    runTo(now + CHECK_MS)
    expect(core.match.players.map(p => p.id)).toEqual(['a', 'b'])
    expect(core.match.phase).toBe('playing')
  })
  it('is listed as its kind with that many seats, and not while it asks who is there', () => {
    table('skirmish', 'Ann')
    expect(listed.at(-1)).toMatchObject({ code: 'ABCDE', host: '', players: 1, seats: 4, queue: 'skirmish' })
    core.hello('b', 'Bob', now)
    expect(listed.at(-1)).toMatchObject({ players: 2 })
    runTo(now + MIN_WAIT)
    expect(listed.at(-1)).toBeNull()
  })
  it('is no longer listed as a table with a seat once every seat is taken: only to be watched', () => {
    table('duel', 'Ann', 'Bob')
    expect(listed.at(-1)).toMatchObject({ players: 2, seats: 2, watch: true })
  })
  it('is still cleaned up when everyone has gone', () => {
    table('duel', 'Ann', 'Bob')
    core.close('a', now); core.close('b', now)
    runTo(now + EMPTY_ROOM_MS)
    expect(saved).toBeNull()
  })
  it('keeps a record of its match, though no start was ever sent', () => {
    table('skirmish', 'Ann', 'Bob', 'Cy')
    runTo(now + MIN_WAIT)
    say('a', { t: 'act', action: { a: 'here' } })
    say('b', { t: 'act', action: { a: 'here' } })
    runTo(now + CHECK_MS)
    expect(saved!.rec?.setup.phase).toBe('lobby')
    expect(saved!.rec?.setup.check?.here).toEqual(['a', 'b'])
    expect(saved!.rec?.steps).toHaveLength(1)
  })
  it('wakes to give up the seat of someone whose connection went', () => {
    table('skirmish', 'Ann', 'Bob')
    core.close('b', now)
    expect(core.match.players.map(p => p.connected)).toEqual([true, false])
    expect(alarm).toBe(now + SEAT_GRACE)
    runTo(now + SEAT_GRACE)
    expect(core.match.players.map(p => p.id)).toEqual(['a'])
    expect(last('state', '*')!.view.players).toHaveLength(1)
    expect(listed.at(-1)).toMatchObject({ players: 1 })
  })
  it('wakes for a held seat before a countdown that ends later, and still for the countdown after it', () => {
    table('skirmish', 'Ann', 'Bob', 'Cy')
    const starts = now + MIN_WAIT
    core.close('c', now)
    expect(alarm).toBe(now + SEAT_GRACE)
    runTo(now + SEAT_GRACE)
    expect(core.match.players).toHaveLength(2)
    expect(alarm).toBe(starts)
  })
  it('forgets the held seat when its player is back in time', () => {
    table('skirmish', 'Ann', 'Bob')
    const dropped = now
    core.close('b', now)
    now += 5000
    core.hello('b', 'Bob', now)
    expect(core.match.players.map(p => p.connected)).toEqual([true, true])
    const starts = now + MIN_WAIT
    expect(alarm).toBe(starts)
    runTo(dropped + SEAT_GRACE)
    expect(core.match.players).toHaveLength(2)
    expect(alarm).toBe(starts)
  })
  it('gives up the seats of a table everyone dropped from, and is still cleaned up after', () => {
    table('duel', 'Ann', 'Bob')
    const t = now
    core.close('a', now); core.close('b', now)
    expect(alarm).toBe(t + SEAT_GRACE)
    runTo(t + SEAT_GRACE)
    expect(core.match.players).toHaveLength(0)
    expect(alarm).toBe(t + EMPTY_ROOM_MS)
    runTo(t + EMPTY_ROOM_MS)
    expect(saved).toBeNull()
  })
  it('wakes for a held seat during the roll-call, and begins when the rest had answered', () => {
    table('skirmish', 'Ann', 'Bob', 'Cy')
    runTo(now + MIN_WAIT - 10_000)
    core.close('c', now)
    const gone = now + SEAT_GRACE
    runTo(now + 10_000)
    say('a', { t: 'act', action: { a: 'here' } })
    say('b', { t: 'act', action: { a: 'here' } })
    expect(core.match.phase).toBe('lobby')
    expect(alarm).toBe(gone)
    runTo(gone)
    expect(core.match.phase).toBe('playing')
    expect(core.match.players.map(p => p.id)).toEqual(['a', 'b'])
    expect(alarm).not.toBeNull()
  })
  it('says when bots may be asked for, and begins against them with a record and a clock', () => {
    table('battle', 'Ann')
    const t = now
    expect(last('welcome', 'a')!.view.fillAt).toBe(t + FILL_WAIT)
    now = t + FILL_WAIT - 1
    say('a', { t: 'act', action: { a: 'fill' } })
    expect(core.match.phase).toBe('lobby')
    now = t + FILL_WAIT
    say('a', { t: 'act', action: { a: 'fill' } })
    expect(core.match.phase).toBe('playing')
    expect(core.match.players.map(p => p.bot)).toEqual([0, 2, 2])
    expect(alarm).not.toBeNull()
    expect(saved!.rec?.setup.phase).toBe('lobby')
    expect(saved!.rec?.steps.map(s => s[1])).toEqual([{ a: 'fill' }])
    // nobody can sit at it now, but it can be watched
    expect(listed.at(-1)).toMatchObject({ watch: true })
  })
})

describe('an open game that can be watched', () => {
  let listed: (Listing | null)[]
  function table(id: string, ...names: string[]) {
    const match = createMatch('ABCDE', 42)
    apply(match, SYSTEM, { a: 'queue', id }, now)
    listed = []
    core = new RoomCore({ ...transport, list: l => { listed.push(l) } }, { match, emptySince: now })
    for (const n of names) core.hello(n[0].toLowerCase(), n, now)
  }
  it('is listed to watch once it is full, and all through the match, and not when the match is over', () => {
    table('duel', 'Ann')
    expect(listed.at(-1)).toMatchObject({ queue: 'duel', players: 1, seats: 2 })
    expect(listed.at(-1)!.watch).toBeUndefined()
    core.hello('b', 'Bob', now)
    expect(listed.at(-1)).toMatchObject({ code: 'ABCDE', queue: 'duel', players: 2, seats: 2, watch: true })
    runTo(now + FULL_WAIT)
    expect(listed.at(-1)).toMatchObject({ watch: true })
    say('a', { t: 'act', action: { a: 'here' } })
    say('b', { t: 'act', action: { a: 'here' } })
    expect(core.match.phase).toBe('playing')
    expect(listed.at(-1)).toMatchObject({ queue: 'duel', players: 2, seats: 2, watch: true })
    core.match.phase = 'over'
    core.alarm(now)
    expect(listed.at(-1)).toBeNull()
  })
  it('is not listed to watch while it asks who is there with seats to spare', () => {
    table('skirmish', 'Ann', 'Bob')
    runTo(now + MIN_WAIT)
    expect(core.match.check).toBeDefined()
    expect(listed.at(-1)).toBeNull()
  })
  it('lets a visitor into a full lobby to watch, and carries them into the match', () => {
    table('duel', 'Ann', 'Bob')
    sent = []
    core.hello('w', 'Wes', now)
    expect(core.match.players.map(p => p.id)).toEqual(['a', 'b'])
    expect(last('welcome', 'w')!.view.phase).toBe('lobby')
    expect(sent.some(s => s.msg.t === 'error')).toBe(false)
    // a watcher has no say in the roll-call, and is not waited for
    runTo(now + FULL_WAIT)
    say('w', { t: 'act', action: { a: 'here' } })
    expect(core.match.check!.here).toEqual([])
    say('a', { t: 'act', action: { a: 'here' } })
    say('b', { t: 'act', action: { a: 'here' } })
    expect(core.match.phase).toBe('playing')
    expect(last('state', '*')!.view.phase).toBe('playing')
    expect(core.match.players.map(p => p.id)).toEqual(['a', 'b'])
  })
  it('tells the list again now and then through a long match, so the entry does not go stale there', () => {
    table('duel', 'Ann', 'Bob')
    runTo(now + FULL_WAIT)
    say('a', { t: 'act', action: { a: 'here' } })
    say('b', { t: 'act', action: { a: 'here' } })
    // it was last told when it filled; nothing the list shows has changed since
    const told = listed.length, filled = now - FULL_WAIT
    now = filled + RELIST_MS - 1
    say('a', { t: 'act', action: { a: 'here' } })
    expect(listed).toHaveLength(told)
    now += 1
    say('a', { t: 'act', action: { a: 'here' } })
    expect(listed).toHaveLength(told + 1)
    expect(listed.at(-1)).toMatchObject({ watch: true })
    say('a', { t: 'act', action: { a: 'here' } })
    expect(listed).toHaveLength(told + 1)
  })
  it('lets in to watch, without a seat, a visitor the table is not for', () => {
    table('rookie', 'Ann')
    sent = []
    core.hello('w', 'Wes', now, undefined, undefined, true)
    expect(core.match.players.map(p => p.id)).toEqual(['a'])
    expect(last('welcome', 'w')!.view.players).toHaveLength(1)
    // someone already seated keeps the seat, whatever is said of them later
    core.hello('a', 'Ann', now, undefined, undefined, true)
    expect(core.match.players.map(p => [p.id, p.connected])).toEqual([['a', true]])
  })
  it('takes from the books the points of those seated who have a rank', () => {
    table('pairs', 'Ann', 'Bob', 'Cy', 'Di')
    core.rank({ a: { placed: true, points: 900 }, b: { placed: false, points: 0 }, zz: { placed: true, points: 5 } }, now)
    expect(core.match.rank).toEqual({ a: 900 })
    runTo(now + FULL_WAIT)
    for (const id of ['a', 'b', 'c', 'd']) say(id, { t: 'act', action: { a: 'here' } })
    expect(core.match.phase).toBe('playing')
    expect(saved!.rec?.setup.rank).toEqual({ a: 900 })
    // kept to be watched, the ranks go by stand-in ids, and the sides come out as they were played
    const replay = buildMatchReplay(saved!.rec!, core.match)
    expect(replay.setup.rank).toEqual({ p1: 900 })
    const run = runMatchReplay(replay, replay.steps.length)
    expect(run.ok && run.match.players.map(p => p.team)).toEqual(core.match.players.map(p => p.team))
  })
})
