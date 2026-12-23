import { botAim, botBanter, botDrive, botGear } from '../shared/bot'
import { SYSTEM, apply, currentPlayerId, minesFor, publicView, type Action, type Effect, type Match } from '../shared/match'
import { MAX_CHAT, MAX_MSGS_PER_SEC, MAX_MSG_BYTES, type ClientMsg, type ServerMsg } from '../shared/protocol'
import { makeRng } from '../shared/rng'
import { MAX_PLAYERS } from '../shared/constants'
import type { Aim } from '../shared/types'

/** A room with no human connected for this long deletes itself. */
export const EMPTY_ROOM_MS = 10 * 60 * 1000
/** How long a bot "thinks" before firing. */
export const BOT_DELAY_MS = 1500
export const BOT_QUICK_MS = 500
export const BOT_QUICK_LEAD_MS = 350
/** a bot swings its gun onto the target this long before it fires, so the shot can be seen coming */
export const BOT_AIM_LEAD_MS = 900

export interface Saved { match: Match; emptySince: number | null }

/** What the public list shows about an open room. */
export interface Listing { code: string; host: string; players: number; seats: number; map: string; teams: boolean }

// whole words only (after undoing the usual digit-for-letter swaps), so place names and surnames are left alone
const RUDE = /\b(fuck\w*|shit\w*|cunt\w*|bitch\w*|asshole\w*|nigg\w*|fag\w*|rape\w*|nazi\w*|whore\w*|dick|cock|pussy|slut\w*)\b/
/** A host's name as strangers will see it on the public list. */
export function publicName(name: string): string {
  const plain = name.toLowerCase().replace(/1|!/g, 'i').replace(/3/g, 'e').replace(/4|@/g, 'a').replace(/0/g, 'o').replace(/5|\$/g, 's')
  return RUDE.test(plain) || /https?:|www\.|\.\w{2,}\b/.test(plain) ? 'A player' : name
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
}

/**
 * Everything a room does, with no Workers APIs in it, so it can be tested with a fake clock.
 * The Durable Object in room.ts is a thin shell around this.
 */
export class RoomCore {
  match: Match
  /** when the last human left; null while someone is here */
  emptySince: number | null
  private rate = new Map<string, { start: number; count: number }>()

  constructor(private io: Transport, saved: Saved) {
    this.match = saved.match
    this.emptySince = saved.emptySince
  }

  static parseHello(raw: unknown): { token: string; name: string } | null {
    const msg = parse(raw)
    if (!msg || msg.t !== 'hello' || typeof msg.token !== 'string' || msg.token.length < 16 || msg.token.length > 64) return null
    return { token: msg.token, name: typeof msg.name === 'string' ? msg.name : '' }
  }

  /** A socket has identified itself. Unknown ids join in the lobby, or just watch once the match is on. */
  hello(id: string, name: string, now: number): void {
    const fx = apply(this.match, SYSTEM, { a: 'join', id, name }, now)
    this.emptySince = null
    this.io.send(id, { t: 'welcome', you: id, view: publicView(this.match, now, true, id) })
    this.dispatch(fx.filter(e => e.e !== 'reject'), now)
    this.settle(now, true)
  }

  /** A player's last socket has gone. */
  close(id: string, now: number): void {
    this.rate.delete(id)
    if (!this.match.players.some(p => p.id === id)) return
    this.dispatch(apply(this.match, SYSTEM, { a: 'connected', id, on: false }, now), now)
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
    if (msg.t === 'chat') {
      const text = typeof msg.text === 'string' ? msg.text.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_CHAT) : ''
      if (!text) return
      const name = this.match.players.find(p => p.id === id)?.name ?? 'Spectator'
      return this.io.broadcast({ t: 'chat', from: id, name, text })
    }
    if (msg.t === 'act') {
      const fx = apply(this.match, id, msg.action as Action, now)
      this.dispatch(fx, now)
      this.settle(now, fx.some(e => e.e !== 'reject' && e.e !== 'aim'))
    }
  }

  /** the aim a bot has shown but not yet fired; only in memory, so it is worked out again if lost */
  private planned: { turn: number; aim: Aim } | null = null

  /** The room's single timer went off. */
  alarm(now: number): void {
    if (this.emptySince !== null) {
      if (now >= this.emptySince + EMPTY_ROOM_MS) {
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
      fx = apply(m, bot, { a: 'fire', aim }, now)
      if (fx.some(e => e.e === 'reject')) fx = apply(m, SYSTEM, { a: 'timeout' }, now)
    } else if (bot && now >= this.botAt() - this.botLead() && now < m.turnEndsAt && this.planned?.turn !== m.turnEndsAt) {
      // gear first: it can change where the bot stands and what wind it shoots in
      const gear = botGear(m, bot, makeRng((m.rngState ^ (now + 7)) >>> 0))
      const used: Effect[] = gear ? apply(m, bot, gear, now).filter(e => e.e !== 'reject') : []
      // then a few steps uphill if the water is close
      for (let i = 0; i < 6 && this.botToMove() === bot; i++) {
        const step = botDrive(m, bot)
        if (!step) break
        const moved = apply(m, bot, step, now)
        if (moved.some(e => e.e === 'reject')) break
        used.push(...moved)
      }
      if (this.botToMove() !== bot) fx = used
      else {
        const aim = botAim(m, bot, makeRng((m.rngState ^ now) >>> 0))
        this.planned = { turn: m.turnEndsAt, aim }
        fx = [...used, ...apply(m, bot, { a: 'aim', aim }, now)]
      }
    } else if (this.timed() && now >= m.turnEndsAt) {
      fx = apply(m, SYSTEM, { a: 'timeout' }, now)
    }
    this.dispatch(fx, now)
    this.settle(now, fx.length > 0)
  }

  private toldMines = false

  private timed(): boolean {
    const p = this.match.phase
    return p === 'playing' || p === 'resolving' || p === 'shop'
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
        // mines are a secret: each player is told only about their own side's, and only while there are any to tell of
        const any = (this.match.mines?.length ?? 0) > 0
        if (any || this.toldMines) for (const p of this.match.players) if (!p.bot && p.connected) this.io.send(p.id, { t: 'mines', mines: minesFor(this.match, p.id) })
        this.toldMines = any
      }
      else this.io.broadcast({ t: 'fx', effect: e })
    }
  }

  private lastListing = 'null'

  /** After any change: note whether the room is empty, persist, and set the next alarm. */
  private settle(now: number, changed: boolean): void {
    const anyone = this.match.players.some(p => !p.bot && p.connected)
    // an open room is listed only while it is a lobby with someone in it and a seat to spare
    const m = this.match
    const entry: Listing | null = m.config.open && m.phase === 'lobby' && anyone && m.players.length < MAX_PLAYERS
      ? { code: m.code, host: publicName(m.players.find(p => p.id === m.hostId)?.name ?? ''), players: m.players.length, seats: MAX_PLAYERS, map: m.config.map ?? 'hills', teams: !!m.config.teams }
      : null
    const key = JSON.stringify(entry)
    if (key !== this.lastListing) { this.lastListing = key; this.io.list?.(entry) }
    if (anyone) this.emptySince = null
    else if (this.emptySince === null) this.emptySince = now
    if (changed) this.io.save({ match: this.match, emptySince: this.emptySince })
    if (this.emptySince !== null) return this.io.setAlarm(this.emptySince + EMPTY_ROOM_MS)
    if (!this.timed()) return this.io.setAlarm(null)
    const aimed = this.planned?.turn === this.match.turnEndsAt
    this.io.setAlarm(this.botToMove() ? Math.min(this.botAt() - (aimed ? 0 : this.botLead()), this.match.turnEndsAt) : this.match.turnEndsAt)
  }
}

function parse(raw: unknown): ClientMsg | null {
  if (typeof raw !== 'string' || raw.length > MAX_MSG_BYTES) return null
  try {
    const msg = JSON.parse(raw)
    return msg && typeof msg === 'object' && typeof msg.t === 'string' ? (msg as ClientMsg) : null
  } catch {
    return null
  }
}
