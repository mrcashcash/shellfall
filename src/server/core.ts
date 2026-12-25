import type { ReportIn } from '../shared/account'
import { clearSky } from '../shared/sky'
import { botAim, botBanter, botDrive, botGear } from '../shared/bot'
import { DEFAULT_RULES, SYSTEM, apply, bankOn, botFinisher, currentPlayerId, funOn, minesFor, publicView, rulesOf, type Action, type Effect, type Match } from '../shared/match'
import { EMOTE_GAP_MS, MAX_CHAT, MAX_MSGS_PER_SEC, MAX_MSG_BYTES, isEmote, type ClientMsg, type ServerMsg } from '../shared/protocol'
import { makeRng } from '../shared/rng'
import { resultOf, type MatchResult } from '../shared/ranking'
import { MAP_CHARS } from '../shared/custommap'
import { RULES_VERSION, matchFingerprint, newRecording, packMatchReplay, record, runMatchReplay, type MatchReplay, type Recording, type ReplayData } from '../shared/replay'
import { MAX_PLAYERS, WATER_LEVEL } from '../shared/constants'
import { queueOf } from '../shared/queue'
import { warResult, type ClubWarResult } from '../shared/clubs'
import type { Aim, Charge, Field, SimEvent, Struct, Tank } from '../shared/types'

/** A room with no human connected for this long deletes itself. */
export const EMPTY_ROOM_MS = 10 * 60 * 1000
/** A room on the public list says so again after this long: well inside the time the list keeps an entry it has not heard of. */
export const RELIST_MS = 10 * 60 * 1000
/** How long a bot "thinks" before firing. */
export const BOT_DELAY_MS = 1500
export const BOT_QUICK_MS = 500
export const BOT_QUICK_LEAD_MS = 350
/** a bot swings its gun onto the target this long before it fires, so the shot can be seen coming */
export const BOT_AIM_LEAD_MS = 900

export interface Saved { match: Match; emptySince: number | null; /** the match being played, written down so that it can be kept whole once it ends */ rec?: Recording | null; /** the code the finished match was kept under, if a player asked */ kept?: string | null; /** what this match has already paid into, or taken from, each account's bank */ paid?: Paid; /** when the finished match went into the books */ resultAt?: number | null }
/** `id` names the match to the accounts, `at` is the stage last reported, `net` what each account had won or lost by then. */
export interface Paid { id: string; at: string; net: Record<string, number> }

/** What the operator is told about a room that is in use, open to the public or not. */
export interface Live { code: string; phase: string; round: number; rounds: number; players: number; people: number; host: string; mode: string; open: boolean; /** the people in it now, so a friend can be found; never shown on a page */ ids?: string[]; /** not a room a newcomer can be seated in */ closed?: boolean }

/** What the public list shows about an open room. */
export interface Listing { code: string; host: string; players: number; seats: number; map: string; teams: boolean; /** connected people, bots left out */ people: number; mode: string; rounds: number; /** a host has changed the rules */ custom: boolean; /** an open game: which kind */ queue?: string; /** an open game that is full or being played: it can be watched, not sat at */ watch?: boolean; /** the average rank points of its people, added by the room when it can ask the books */ level?: number }

// whole words only (after undoing the usual digit-for-letter swaps), so place names and surnames are left alone
const RUDE = /\b(fuck\w*|shit\w*|cunt\w*|bitch\w*|asshole\w*|nigg\w*|fag\w*|rape\w*|nazi\w*|whore\w*|dick|cock|pussy|slut\w*)\b/
/** A host's name as strangers will see it on the public list. */
export function publicName(name: string): string {
  const plain = name.toLowerCase().replace(/1|!/g, 'i').replace(/3/g, 'e').replace(/4|@/g, 'a').replace(/0/g, 'o').replace(/5|\$/g, 's')
  return RUDE.test(plain) || /https?:|www\.|\.\w{2,}\b/.test(plain) ? 'A player' : name
}

/** A result as the books are sent it: a club match also says which challenge it settles and which club won. */
export type Recorded = MatchResult & { clubMatch?: ClubWarResult }

/** A finished match's result with the names strangers may see, and for a club match how it is counted between the two clubs. */
function forBooks(m: Match, result: MatchResult): Recorded {
  return { ...result, players: result.players.map(p => ({ ...p, name: publicName(p.name) })), ...(m.config.clubMatch ? { clubMatch: warResult(m.config.clubMatch, result.players) } : {}) }
}

export interface Transport {
  /** put the room on the public list, or take it off with null; optional so tests can leave it out */
  list?(entry: Listing | null): void
  /** to every socket of one player */
  send(id: string, msg: ServerMsg): void
  broadcast(msg: ServerMsg): void
  /** one alarm at a time; null cancels it */
  setAlarm(at: number | null): void
  /** null means: delete everything */
  save(state: Saved | null): void
  /** a match has finished: write it in the record books. Called once a match */
  record?(result: Recorded): void
  /** keep the shot that ended a round where anyone can watch it; returns its code, or null if it was not kept */
  keepReplay?(data: ReplayData): string | null
  /** what a match has won or lost for logged-in players since the room last said */
  bank?(changes: { id: string; delta: number; stake?: number }[], match: string, final: boolean): void
  /** tell the operator's list how the room stands, or with null that it is gone */
  track?(live: Live | null): void
  /** until when this player may not chat or send emotes; 0 or absent if they may */
  muted?(id: string): number
  /** one player's complaint about another, for the people who run the game */
  report?(r: ReportIn): void
}

type Shot = Extract<Effect, { e: 'shot' }>
/** What a replay needs of the match as it stood before a shot. */
interface Before { tanks: Tank[]; structs: Struct[]; fires: number[][]; fields: Field[]; charges: Charge[]; heights: Float32Array; wind: { x: number; y: number; z: number }; water: number }

function snapshot(m: Match): Before | null {
  const w = m.world
  if (!w || m.phase !== 'playing') return null
  return {
    tanks: structuredClone(w.tanks), structs: structuredClone(w.structs ?? []), fires: m.fires.map(f => [...f.cells]), fields: structuredClone(m.fields ?? []), charges: structuredClone(m.charges ?? []),
    heights: Float32Array.from(w.terrain.h), wind: { ...w.wind }, water: w.water ?? WATER_LEVEL,
  }
}

/**
 * The public record of a round's last shot. Anyone with the code can read it, so it carries no room code, the players
 * get stand-in ids in place of the room's own, and their names are the ones strangers are allowed to see.
 */
export function buildReplay(m: Match, before: Before, shot: Shot, now: number): ReplayData {
  const alias = new Map(m.players.map((p, i) => [p.id, `p${i + 1}`]))
  const as = (id: string): string => (id.startsWith('decoy:') ? `decoy:${as(id.slice(6))}` : alias.get(id) ?? id)
  const events = shot.events.map((e): SimEvent => (e.k === 'hit' || e.k === 'death' ? { ...e, tank: as(e.tank), by: as(e.by) } : e.k === 'fall' || e.k === 'shove' || e.k === 'mend' ? { ...e, tank: as(e.tank) } : e))
  return {
    v: 1, at: now, round: m.round, rounds: m.config.rounds, teams: !!m.config.teams, map: m.config.map ?? 'hills',
    // the client picks the clear-weather sky from the room code and the round; the code itself stays private
    sky: clearSky(m.code, m.round),
    weather: m.weather ?? 'clear', wind: before.wind, water: before.water,
    players: m.players.map(p => ({ id: as(p.id), name: publicName(p.name), color: p.color, body: p.body, bot: p.bot, ...(p.team !== undefined ? { team: p.team } : {}), ...(p.paint ? { paint: p.paint } : {}), ...(p.top ? { top: p.top } : {}), ...(p.gear ? { gear: p.gear } : {}) })),
    tanks: before.tanks.map(t => ({ ...t, id: as(t.id), ...(t.decoy ? { decoy: as(t.decoy) } : {}) })),
    structs: before.structs, fires: before.fires, fields: before.fields, ...(before.charges.length ? { charges: before.charges.map(c => ({ ...c, by: as(c.by) })) } : {}),
    terrain: Array.from(before.heights, h => Math.round(h * 100) / 100),
    shot: { shooter: as(shot.shooter), aim: shot.aim, events, duration: shot.duration, ...(shot.finish ? { finish: { ...shot.finish, tank: as(shot.finish.tank) } } : {}) },
    ...(funOn(m.config) ? {} : { serious: true as const }),
  }
}

/**
 * A whole match in the form anyone may read: like the single shot above it carries no room code, people have stand-in ids
 * (bots keep theirs: what a bot buys depends on it, and it names nobody) and names are the ones strangers may see.
 * Nothing about who watched, who may sit, or seats held for people who left the lobby goes with it.
 */
export function buildMatchReplay(rec: Recording, m: Match): MatchReplay {
  const alias = new Map(rec.setup.players.map((p, i) => [p.id, p.bot ? p.id : `p${i + 1}`]))
  const as = (id: string): string => alias.get(id) ?? id
  const setup = structuredClone(rec.setup)
  for (const p of setup.players) {
    p.id = as(p.id); p.name = publicName(p.name)
    // left over from a match before this one, and it names a real player
    delete p.outBy; delete p.roundPaid
    // what an account holds is nobody else's business: it stays only where the match cannot be run again without it
    if (p.bank !== undefined && (!bankOn(setup.config) || p.bank <= p.money)) delete p.bank
  }
  setup.hostId = as(setup.hostId)
  // an open game's record begins in its roll-call: who had answered goes by the same stand-in ids
  // only those still seated: someone who answered and then left is not in the match, and their id is not kept
  if (setup.check) setup.check.here = setup.check.here.filter(id => alias.has(id)).map(as)
  // seats kept for players who dropped decide who is in the match, so they go by the stand-in ids too
  if (setup.away) setup.away = Object.fromEntries(Object.entries(setup.away).filter(([id]) => alias.has(id)).map(([id, at]) => [as(id), at]))
  // the scene picks the clear-weather sky from the first and last letters of the room code: these two give the same sky
  const sky = clearSky(m.code, 0)
  setup.code = 'A' + (['B', 'C', 'D', 'E', 'F', 'G'].find(c => clearSky('A' + c, 0) === sky) ?? 'B')
  // rank points decide the sides of an open game, so they too go by the stand-in ids
  if (setup.rank) setup.rank = Object.fromEntries(Object.entries(setup.rank).filter(([id]) => alias.has(id)).map(([id, points]) => [as(id), points]))
  delete setup.held; delete setup.allow; delete setup.picks; delete setup.watchers
  // left from an earlier match's mode, keyed by real ids, and set afresh when a match starts
  delete setup.bases; delete setup.prize; delete setup.hill; delete setup.bolt
  const steps = rec.steps.map(([by, action, at]): MatchReplay['steps'][number] =>
    [as(by), action.a === 'join' || action.a === 'leave' || action.a === 'connected' ? { ...action, id: as(action.id) } : action, at - rec.at])
  return { v: 2, kind: 'match', rules: RULES_VERSION, at: rec.at, setup, steps, check: matchFingerprint(m) }
}

/** Matches whose record may be shown to anyone: not one played for a public table or a cup, and not the one-player modes. */
const keepable = (m: Match): boolean => !m.config.tournament && !m.config.daily && m.config.campaign == null && m.config.mode !== 'range'

/**
 * Everything a room does, with no Workers APIs in it, so it can be tested with a fake clock.
 * The Durable Object in room.ts is a thin shell around this.
 */
export class RoomCore {
  match: Match
  /** when the last human left; null while someone is here */
  emptySince: number | null
  private rate = new Map<string, { start: number; count: number }>()
  /** when each player last sent an emote; only in memory */
  private emoted = new Map<string, number>()
  /** the last lines of chat, oldest first, to go with a report; only in memory */
  private said: string[] = []
  /** who has reported whom here, so each complaint is made once */
  private reported = new Set<string>()

  /** true once this match's result has been handed on, so it is never counted twice */
  private recorded: boolean
  /** when the finished match went into the books: what a replay kept afterwards is tied to it by */
  private at: number | null
  get resultAt(): number | null { return this.at }

  constructor(private io: Transport, saved: Saved) {
    this.match = saved.match
    // a room woken from storage with its match already over reported it before it slept
    this.recorded = saved.match.phase === 'over'
    this.at = this.recorded ? saved.resultAt ?? null : null
    this.emptySince = saved.emptySince
    this.rec = saved.rec ?? null
    this.kept = saved.kept ?? null
    this.paid = saved.paid ?? { id: '', at: '', net: {} }
  }

  private paid: Paid

  /** the match being played, as it is written down; null in the lobby, and in a room that woke without one */
  private rec: Recording | null
  private kept: string | null

  /**
   * The one way this room changes its match. From the moment a match starts until it is over, every action the rules
   * accept is written down, so the whole match can be run again from how it began.
   */
  private apply(by: string, action: Action, now: number): Effect[] {
    const m = this.match
    // an open game is never sent a start: it begins on the last answer to its roll-call, when the roll-call runs out, or against bots
    const starts = m.phase === 'lobby' && (action?.a === 'start' || (!!m.config.queue && (action?.a === 'here' || action?.a === 'timeout' || action?.a === 'fill')))
    if (starts) {
      // The accounts set each bank aside just before a start. A start that reaches here without that brings none: what
      // was heard when a player joined is not money to play with.
      if (!this.granted && this.io.bank) for (const p of m.players) if (p.bank !== undefined) p.bank = 0
      this.granted = false
    }
    const before = starts ? structuredClone(m) : null
    const live = m.phase !== 'lobby' && m.phase !== 'over'
    const wasOver = m.phase === 'over'
    const fx = apply(m, by, action, now)
    if (fx.some(e => e.e === 'reject')) return fx
    // only what did begin a match is the start of its record
    const setup = m.phase !== 'lobby' ? before : null
    // a record is a nicety: failing to keep one must never get in the way of the match
    try {
      if (setup) { this.rec = newRecording(setup, now); this.kept = null }
      if ((setup || live) && this.rec) record(this.rec, by, action, now)
    } catch { this.rec = null }
    if (m.phase === 'lobby') { this.rec = null; this.kept = null }
    // A kept replay shows how its match's dice stood. The next match in the room must not follow from them, so it gets new ones.
    // Every rematch, the day's challenge included: its own start sets the day's dice again, and a room that drops the challenge must not keep them.
    // however it began: by the host, or by the last vote to play again
    if (wasOver && m.phase === 'lobby') {
      const [a, b] = crypto.getRandomValues(new Uint32Array(2))
      m.seed = a; m.rngState = a; m.crateRng = b; m.mineKey = [...crypto.getRandomValues(new Uint32Array(8))]
    }
    return fx
  }

  /**
   * A player asks for the finished match to be kept where anyone can watch it. Gives the text to store, or the code it
   * is already stored under, or why not. Before it is offered the record is run through the rules once: a record that
   * does not give this match back is not kept.
   */
  matchReplayText(id: string): { text: string } | { code: string } | { error: string } {
    const m = this.match
    if (m.phase !== 'over') return { error: 'the match is not over' }
    if (!m.players.some(p => p.id === id && !p.bot)) return { error: 'only for players in the match' }
    if (this.kept) return { code: this.kept }
    let text: string | null = null
    try {
      if (this.rec && !this.rec.full && keepable(m)) {
        const replay = buildMatchReplay(this.rec, m)
        if (runMatchReplay(replay).ok) text = packMatchReplay(replay)
      }
    } catch { /* not kept */ }
    return text ? { text } : { error: 'this match cannot be kept' }
  }

  /** The match has been stored under this code: whoever asks next is given the same one. */
  matchKept(code: string): void {
    if (this.match.phase !== 'over') return
    this.kept = code
    this.io.save(this.saved())
  }

  private saved(): Saved {
    return { match: this.match, emptySince: this.emptySince, ...(this.rec ? { rec: this.rec } : {}), ...(this.kept ? { kept: this.kept } : {}), ...(this.paid.at ? { paid: this.paid } : {}), ...(this.at !== null ? { resultAt: this.at } : {}) }
  }

  static parseHello(raw: unknown): { token: string; name: string; session?: string } | null {
    const msg = parse(raw)
    if (!msg || msg.t !== 'hello' || typeof msg.token !== 'string' || msg.token.length < 16 || msg.token.length > 64) return null
    return { token: msg.token, name: typeof msg.name === 'string' ? msg.name : '', ...(msg.session !== undefined ? { session: String(msg.session).slice(0, 80) } : {}) }
  }

  /**
   * A socket has identified itself. Unknown ids join in the lobby, or just watch once the match is on.
   * `bank` is given for a logged-in player: what their account holds. `club` is the club the books say they are in,
   * asked only where it decides their seat.
   */
  hello(id: string, name: string, now: number, bank?: number, club?: string, watch?: boolean): void {
    // `watch` is for a visitor the table is not for: they get no new seat, and a seat they already hold is theirs still
    const fx = watch && !this.match.players.some(p => p.id === id) ? [] : this.apply(SYSTEM, { a: 'join', id, name, ...(club ? { club } : {}) }, now)
    // only between matches: a match under way goes on with what it began with
    if (bank !== undefined && this.match.phase === 'lobby') this.apply(SYSTEM, { a: 'bank', id, money: bank }, now)
    this.emptySince = null
    this.io.send(id, { t: 'welcome', you: id, view: publicView(this.match, now, true, id) })
    this.dispatch(fx.filter(e => e.e !== 'reject'), now)
    // a tournament duel begins the moment both players are in the room
    const m = this.match
    if (m.config.tournament && m.phase === 'lobby' && m.players.length === 2) this.dispatch(this.apply(SYSTEM, { a: 'start' }, now).filter(e => e.e !== 'reject'), now)
    this.settle(now, true)
  }

  /** A player's last socket has gone. */
  /**
   * The host is about to start a match that banks are brought to: the people in it, whose money has to be set aside
   * first. Null for any other message.
   */
  starting(id: string, raw: unknown, clubs = false): string[] | null {
    const m = this.match
    if (m.phase !== 'lobby' || m.hostId !== id || !(clubs ? m.config.clubMatch : bankOn(m.config))) return null
    // read exactly as `receive` will read it, so nothing that starts a match can pass here unseen
    const msg = parse(raw)
    if (msg?.t !== 'act' || (msg.action as { a?: unknown } | null)?.a !== 'start') return null
    return m.players.filter(p => !p.bot).map(p => p.id)
  }

  /** set by `banks` and used up by the next start: a start that comes without it brings no banks at all */
  private granted = false

  /** What the accounts say each logged-in player may bring, just before the start. Anyone they did not answer for brings nothing. */
  banks(granted: Record<string, number>, now: number): void {
    if (this.match.phase !== 'lobby') return
    this.granted = true
    for (const p of [...this.match.players]) if (!p.bot && p.bank !== undefined) this.dispatch(this.apply(SYSTEM, { a: 'bank', id: p.id, money: granted[p.id] ?? 0 }, now).filter(e => e.e !== 'reject'), now)
  }

  /** Whether this room wants the ranks of those seated: an open game in sides, before it begins. */
  wantsRanks(): boolean {
    const m = this.match
    return m.phase === 'lobby' && !!queueOf(m.config.queue)?.teams
  }

  /** What the record books say of people here: the points of those seated who have a rank, so the sides can be made even. */
  rank(ranks: Record<string, { placed: boolean; points: number } | undefined>, now: number): void {
    if (!this.wantsRanks()) return
    for (const p of this.match.players) {
      const r = p.bot ? undefined : ranks[p.id]
      if (r?.placed && Number.isFinite(r.points)) this.apply(SYSTEM, { a: 'rank', id: p.id, points: r.points }, now)
    }
    this.io.save(this.saved())
  }

  /** A line to the whole room from the people who run the game. */
  say(text: string): void {
    const line = text.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_CHAT)
    if (line) this.io.broadcast({ t: 'chat', from: '', name: 'Admin', text: line })
  }

  close(id: string, now: number): void {
    this.rate.delete(id)
    if (!this.match.players.some(p => p.id === id)) return
    this.dispatch(this.apply(SYSTEM, { a: 'connected', id, on: false }, now), now)
    this.settle(now, true)
  }

  /** A raw frame from an identified socket. Junk, oversized frames and floods are dropped. */
  receive(id: string, raw: unknown, now: number): void {
    const r = this.rate.get(id)
    if (!r || now - r.start >= 1000) this.rate.set(id, { start: now, count: 1 })
    else if (++r.count > MAX_MSGS_PER_SEC) return
    const msg = parse(raw)
    if (!msg) return
    if (msg.t === 'ping') return this.io.send(id, { t: 'pong' })
    if ((msg.t === 'chat' || msg.t === 'emote') && (this.io.muted?.(id) ?? 0) > now) return this.io.send(id, { t: 'error', why: 'muted' })
    if (msg.t === 'chat') {
      const text = typeof msg.text === 'string' ? msg.text.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_CHAT) : ''
      if (!text) return
      const me = this.match.players.find(p => p.id === id), name = me?.name ?? 'Spectator'
      this.said.push(`${name}${msg.team === true ? ' (team)' : ''}: ${text}`)
      if (this.said.length > 30) this.said.shift()
      // a team line goes to the sender's own side and nobody else; without teams it is an ordinary line
      if (msg.team === true && this.match.config.teams && me?.team !== undefined) {
        for (const p of this.match.players) if (p.team === me.team && !p.bot) this.io.send(p.id, { t: 'chat', from: id, name, text, team: true })
        return
      }
      return this.io.broadcast({ t: 'chat', from: id, name, text })
    }
    if (msg.t === 'emote') {
      if (!isEmote(msg.emote) || !this.match.players.some(p => p.id === id)) return
      const last = this.emoted.get(id)
      if (last !== undefined && now - last < EMOTE_GAP_MS) return
      this.emoted.set(id, now)
      return this.io.broadcast({ t: 'emote', from: id, emote: msg.emote })
    }
    if (msg.t === 'report') {
      const target = this.match.players.find(p => p.id === msg.target && !p.bot), key = `${id}>${String(msg.target)}`
      if (!target || target.id === id || this.reported.has(key) || this.reported.size >= 40) return
      this.reported.add(key)
      const reason = typeof msg.reason === 'string' ? msg.reason.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200) : ''
      this.io.report?.({ room: this.match.code, by: id, byName: this.match.players.find(p => p.id === id)?.name ?? 'Spectator', target: target.id, targetName: target.name, reason, chat: [...this.said] })
      return
    }
    if (msg.t === 'act') {
      // a watcher's name is shown to the whole room, so it goes through the same filter as a host's on the public list
      const action = msg.action as Action
      if (action && action.a === 'pick' && typeof action.name === 'string') action.name = publicName(action.name.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16))
      const fx = this.act(id, action, now)
      this.dispatch(fx, now)
      // a call is between the watcher and the server: they alone are told it was taken, after the news that goes to everyone
      if (action?.a === 'pick' && !fx.some(e => e.e === 'reject')) this.io.send(id, { t: 'state', view: publicView(this.match, now, false, id) })
      this.settle(now, fx.some(e => e.e !== 'reject' && e.e !== 'aim'))
    }
  }

  /** the round-ending shot that was just kept as a replay, and the code it goes out with */
  private replay: { shot: Effect; code: string } | null = null

  /** Applies an action. A shot that ends the round is also kept as a replay, as the match stood before it. */
  private act(by: string, action: Action, now: number): Effect[] {
    this.replay = null
    const before = this.io.keepReplay && action && action.a === 'fire' ? snapshot(this.match) : null
    const fx = this.apply(by, action, now)
    const shot = before && fx.find((e): e is Shot => e.e === 'shot' && !!e.final)
    if (before && shot) {
      // a replay is a nicety: failing to keep one must never get in the way of the match
      try {
        const code = this.io.keepReplay!(buildReplay(this.match, before, shot, now))
        if (code) this.replay = { shot, code }
      } catch { /* no replay this time */ }
    }
    return fx
  }

  /** the aim a bot has shown but not yet fired; only in memory, so it is worked out again if lost */
  private planned: { turn: number; aim: Aim } | null = null

  /**
   * A match everyone walked out of still happened: it is written down as it stood, with those who left placed as
   * leavers. Otherwise closing the tab would be a way to lose nothing.
   */
  private abandon(now: number): void {
    const m = this.match
    if (this.recorded || !['playing', 'resolving', 'shop'].includes(m.phase)) return
    m.phase = 'over'
    this.recorded = true
    const result = resultOf(m, now)
    if (!result) return
    // in a tournament someone still goes through, or the draw would stall: those who left rank last, then score decides
    const kept = result
    this.at = result.at
    try { this.io.record?.(forBooks(m, kept)) } catch { /* not recorded */ }
  }

  /** The room's single timer went off. */
  alarm(now: number): void {
    // a seat kept at an open game is given up on time even when nobody is left to see it
    const due = this.openAt()
    if (this.emptySince !== null && !(due !== null && now >= due)) {
      if (now >= this.emptySince + EMPTY_ROOM_MS) {
        this.abandon(now)
        this.io.save(null)
        this.io.setAlarm(null)
      } else this.io.setAlarm(this.emptySince + EMPTY_ROOM_MS)
      return
    }
    const m = this.match
    const bot = this.botToMove()
    let fx: Effect[] = []
    if (bot && now >= this.botAt() && now < m.turnEndsAt) {
      const aim = this.planned?.turn === m.turnEndsAt ? this.planned.aim : botAim(m, bot, makeRng((m.rngState ^ now) >>> 0))
      this.planned = null
      fx = this.act(bot, { a: 'fire', aim, finish: botFinisher(m, bot) }, now)
      if (fx.some(e => e.e === 'reject')) fx = this.apply(SYSTEM, { a: 'timeout' }, now)
    } else if (bot && now >= this.botAt() - this.botLead() && now < m.turnEndsAt && this.planned?.turn !== m.turnEndsAt) {
      // gear first: it can change where the bot stands and what wind it shoots in
      const gear = botGear(m, bot, makeRng((m.rngState ^ (now + 7)) >>> 0))
      const used: Effect[] = gear ? this.apply(bot, gear, now).filter(e => e.e !== 'reject') : []
      // then a few steps uphill if the water is close
      for (let i = 0; i < 12 && this.botToMove() === bot; i++) {
        const step = botDrive(m, bot)
        if (!step) break
        const moved = this.apply(bot, step, now)
        if (moved.some(e => e.e === 'reject')) break
        used.push(...moved)
      }
      if (this.botToMove() !== bot) fx = used
      else {
        const aim = botAim(m, bot, makeRng((m.rngState ^ now) >>> 0))
        this.planned = { turn: m.turnEndsAt, aim }
        fx = [...used, ...this.apply(bot, { a: 'aim', aim }, now)]
      }
    } else if (this.timed() && now >= m.turnEndsAt) {
      fx = this.apply(SYSTEM, { a: 'timeout' }, now)
    } else if (this.openAt() !== null && now >= this.openAt()!) {
      // an open game: time to ask who is there, or the asking is over
      fx = this.apply(SYSTEM, { a: 'timeout' }, now)
    }
    this.dispatch(fx, now)
    this.settle(now, fx.length > 0)
  }

  // true, so a room that slept while mines were out still tells everyone when the last one goes
  private toldMines = true

  private timed(): boolean {
    const p = this.match.phase
    return p === 'playing' || p === 'resolving' || p === 'shop'
  }

  /**
   * When an open game in its lobby next needs the clock: the end of its roll-call, or else the end of its wait, or
   * sooner the end of a seat kept for someone who dropped. Null for anything else.
   */
  private openAt(): number | null {
    const m = this.match
    if (m.phase !== 'lobby' || !m.config.queue) return null
    const at = Math.min(m.check?.until ?? m.startsAt ?? Infinity, ...Object.values(m.away ?? {}))
    return Number.isFinite(at) ? at : null
  }

  private botToMove(): string | null {
    if (this.match.phase !== 'playing') return null
    const id = currentPlayerId(this.match)
    return id && this.match.players.find(p => p.id === id)?.bot ? id : null
  }

  private botAt(): number {
    return this.match.turnEndsAt - this.match.config.turnSecs * 1000 + (this.humanInPlay() ? BOT_DELAY_MS : BOT_QUICK_MS)
  }

  private botLead(): number {
    return this.humanInPlay() ? BOT_AIM_LEAD_MS : BOT_QUICK_LEAD_MS
  }

  /** With no human tank left alive the bots stop pausing for effect, so the round wraps up quickly. */
  private humanInPlay(): boolean {
    const m = this.match
    return !!m.world && m.world.tanks.some(t => t.alive && m.players.some(p => p.id === t.id && !p.bot))
  }

  private dispatch(fx: Effect[], now: number): void {
    for (const e of fx) {
      if (e.e === 'shot') {
        const line = botBanter(this.match, e.events, makeRng((this.match.rngState ^ now) >>> 0))
        if (line) this.io.broadcast({ t: 'chat', ...line })
      }
      if (e.e === 'reject') this.io.send(e.to, { t: 'error', why: e.why })
      else if (e.e === 'state') {
        this.io.broadcast({ t: 'state', view: publicView(this.match, now, !!e.terrain) })
        // a vote is its owner's to see: each voter is told their own, after the count that goes to everyone
        if (this.match.phase === 'over' && this.match.votes) for (const id of Object.keys(this.match.votes)) this.io.send(id, { t: 'state', view: publicView(this.match, now, false, id) })
        // mines are a secret: each player is told only about their own side's, and only while there are any to tell of
        const any = (this.match.mines?.length ?? 0) > 0
        if (any || this.toldMines) for (const p of this.match.players) if (!p.bot && p.connected) this.io.send(p.id, { t: 'mines', mines: minesFor(this.match, p.id) })
        this.toldMines = any
      }
      else {
        this.io.broadcast({ t: 'fx', effect: e, ...(this.replay?.shot === e ? { replay: this.replay.code } : {}) })
        // a tank that drives carries its mine detector with it: its player is told afresh what it can find from there
        if (e.e === 'moved' && this.match.mines?.length) {
          const p = this.match.players.find(k => k.id === e.id)
          if (p && !p.bot && p.connected && (p.upgrades?.detector ?? 0) > 0) this.io.send(p.id, { t: 'mines', mines: minesFor(this.match, p.id) })
        }
      }
    }
    // a mine that goes off under a drive leaves a tank that lives through it with its turn, so no word goes to everyone
    // after it: those who were shown the mine are told afresh, or its mark would lie there until the turn changed
    if (fx.some(e => e.e === 'moved') && fx.some(e => e.e === 'burn') && !fx.some(e => e.e === 'state')) {
      for (const p of this.match.players) if (!p.bot && p.connected) this.io.send(p.id, { t: 'mines', mines: minesFor(this.match, p.id) })
      this.toldMines = (this.match.mines?.length ?? 0) > 0
    }
  }

  // empty, so the first change after the room wakes always reports: what it last told the list is not remembered
  private lastListing = ''
  private listedAt = 0

  private lastLive = ''

  /**
   * Tells the accounts what the match has won or lost for logged-in players. Said when a round has been paid out, when the
   * shop shuts and when the match ends, and each time only the difference from what was said before. The first report of a
   * match also says what each account began it with, and the last says the match is over.
   */
  private payBanks(now: number): void {
    const m = this.match
    if (m.phase === 'lobby') { if (this.paid.at) this.paid = { id: '', at: '', net: {} }; return }
    if (m.phase === 'resolving') return
    const at = `${m.phase}:${m.round}`
    if (at === this.paid.at) return
    const first = this.paid.at === ''
    if (first) this.paid.id = m.code
    this.paid.at = at
    const changes: { id: string; delta: number; stake?: number }[] = []
    for (const p of m.players) {
      if (p.bot || p.stake === undefined) continue
      const net = Math.round(p.money - p.stake), delta = net - (this.paid.net[p.id] ?? 0)
      if (delta || first || m.phase === 'over') changes.push({ id: p.id, delta, ...(first ? { stake: p.stake } : {}) })
      this.paid.net[p.id] = net
    }
    // the banks are a nicety: failing to write in them must never get in the way of the room
    try { if (changes.length) this.io.bank?.(changes, this.paid.id, m.phase === 'over') } catch { /* not paid */ }
  }

  /** After any change: note whether the room is empty, persist, and set the next alarm. */
  private settle(now: number, changed: boolean): void {
    if (changed) this.payBanks(now)
    const was = this.at
    if (this.match.phase !== 'over') { this.recorded = false; this.at = null }
    else if (!this.recorded) {
      this.recorded = true
      const result = resultOf(this.match, now)
      // the books are a nicety: failing to write in them must never get in the way of the room
      if (result) this.at = result.at
      try { if (result) this.io.record?.(forBooks(this.match, result)) } catch { /* not recorded */ }
    }
    const anyone = this.match.players.some(p => !p.bot && p.connected)
    // an open room is listed only while it is a lobby with someone in it and a seat to spare
    const m = this.match
    // and never one a stranger could not take a seat in: a set challenge, a tournament duel, a one-player mode
    const closed = !!m.config.daily || !!m.config.tournament || !!m.allow || m.config.campaign != null || m.config.mode === 'range' || !!m.config.clubMatch
    // an open game has as many seats as its kind, nobody's name on it, and is not for newcomers while it asks who is there
    const q = queueOf(m.config.queue), seats = q?.seats ?? MAX_PLAYERS
    // an open game that is full, or being played, is listed to be watched until its match is over
    const watch = !!q && (m.phase === 'lobby' ? m.players.length >= seats : m.phase !== 'over')
    const entry: Listing | null = m.config.open && !closed && anyone && (watch || (m.phase === 'lobby' && m.players.length < seats && !(q && m.check)))
      ? { code: m.code, host: q ? '' : publicName(m.players.find(p => p.id === m.hostId)?.name ?? ''), ...(q ? { queue: q.id } : {}), ...(watch ? { watch } : {}), players: m.players.length, people: m.players.filter(p => !p.bot && p.connected).length, seats, map: m.config.map ?? 'hills', teams: !!m.config.teams, mode: m.config.mode ?? 'classic', rounds: m.config.rounds, custom: JSON.stringify(rulesOf(m.config)) !== JSON.stringify(DEFAULT_RULES) || !!m.config.custom }
      : null
    const key = JSON.stringify(entry)
    // the list drops an entry it has not heard of for a long while: a match that goes on is said again now and then
    if (key !== this.lastListing || (entry && now - this.listedAt >= RELIST_MS)) { this.lastListing = key; this.listedAt = now; this.io.list?.(entry) }
    const live: Live = { code: m.code, phase: m.phase, round: m.round, rounds: m.config.rounds, players: m.players.length, people: m.players.filter(p => !p.bot && p.connected).length, host: m.players.find(p => p.id === m.hostId)?.name ?? '', mode: m.config.mode ?? 'classic', open: !!m.config.open, ids: m.players.filter(p => !p.bot && p.connected).map(p => p.id), closed }
    const liveKey = JSON.stringify(live)
    if (liveKey !== this.lastLive) { this.lastLive = liveKey; try { this.io.track?.(live) } catch { /* not listed */ } }
    if (anyone) this.emptySince = null
    else if (this.emptySince === null) this.emptySince = now
    // the time of the result is part of what is kept, whatever else did or did not change
    if (changed || this.at !== was) this.io.save(this.saved())
    if (this.emptySince !== null) return this.io.setAlarm(Math.min(this.emptySince + EMPTY_ROOM_MS, this.openAt() ?? Infinity))
    if (!this.timed()) return this.io.setAlarm(this.openAt())
    const aimed = this.planned?.turn === this.match.turnEndsAt
    this.io.setAlarm(this.botToMove() ? Math.min(this.botAt() - (aimed ? 0 : this.botLead()), this.match.turnEndsAt) : this.match.turnEndsAt)
  }
}

function parse(raw: unknown): ClientMsg | null {
  // a drawn map is the one message allowed to be long, and it is always the same length
  const roomy = typeof raw === 'string' && raw.length < MAP_CHARS + 200 && raw.startsWith('{"t":"act","action":{"a":"map"')
  if (typeof raw !== 'string' || (raw.length > MAX_MSG_BYTES && !roomy)) return null
  try {
    const msg = JSON.parse(raw)
    return msg && typeof msg === 'object' && typeof msg.t === 'string' ? (msg as ClientMsg) : null
  } catch {
    return null
  }
}
