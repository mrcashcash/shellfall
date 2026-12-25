import { friendRooms } from '../shared/friends'
import { inRooms } from '../shared/clubs'
import { MAX_PLAYERS } from '../shared/constants'
import { DurableObject } from 'cloudflare:workers'
import type { Listing, Live } from './core'
import type { Env } from './index'
import { pickRoom } from '../shared/quick'
import { modeOfDay, queueOf, seatAt, shown } from '../shared/queue'
import { dayOf } from '../shared/daily'

/** how long a room stays listed without news from it */
const STALE_MS = 30 * 60_000
const MAX_LISTED = 30
/** how long a seat is held at a table nobody has arrived at yet */
const HELD_MS = 60_000
const ROOM_CODE = /^[A-Z]{5}$/

/** The public list of open lobbies. Rooms report here when they open, change or close; there is one of these. */
export class Directory extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/set' && req.method === 'POST') {
      const body = (await req.json()) as { code: string; entry: Listing | null }
      if (body.entry) await this.ctx.storage.put(`r:${body.code}`, { ...body.entry, at: Date.now() })
      else await this.ctx.storage.delete(`r:${body.code}`)
      return new Response('ok')
    }
    // every room in use, open or not, for the operator's page: rooms report here as they change and when they go
    if (url.pathname === '/track' && req.method === 'POST') {
      const body = (await req.json()) as { code: string; live: Live | null }
      if (body.live) await this.ctx.storage.put(`a:${body.code}`, { ...body.live, at: Date.now() })
      else await this.ctx.storage.delete(`a:${body.code}`)
      return new Response('ok')
    }
    // where friends are: the room each of the ids given is waiting in, if it can still be joined
    if (url.pathname === '/where') {
      const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean).slice(0, 200)
      const all = await this.ctx.storage.list<Live & { at: number }>({ prefix: 'a:' })
      return Response.json({ rooms: friendRooms(ids, [...all.values()].filter(e => Date.now() - e.at <= 86_400_000), MAX_PLAYERS) })
    }
    // who of the ids given is in a room right now, for a club's page: read only, and no room is named
    if (url.pathname === '/in') {
      const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean).slice(0, 200)
      const all = await this.ctx.storage.list<Live & { at: number }>({ prefix: 'a:' })
      return Response.json({ ids: inRooms(ids, [...all.values()].filter(e => Date.now() - e.at <= 86_400_000)) })
    }
    if (url.pathname === '/live') {
      const all = await this.ctx.storage.list<Live & { at: number }>({ prefix: 'a:' })
      // a room with no news for a day has gone without saying so
      const gone = [...all].filter(([, e]) => Date.now() - e.at > 86_400_000).map(([key]) => key)
      if (gone.length) await this.ctx.storage.delete(gone.slice(0, 128))
      return Response.json({ rooms: [...all.values()].map(({ ids: _ids, closed: _closed, ...e }) => e).filter(e => Date.now() - e.at <= 86_400_000).sort((a, b) => b.at - a.at).slice(0, url.searchParams.has('all') ? undefined : 300) }, { headers: { 'cache-control': 'no-store' } })
    }
    const all = await this.ctx.storage.list<Listing & { at: number }>({ prefix: 'r:' })
    const now = Date.now(), fresh: (Listing & { at: number })[] = [], old: string[] = []
    // a listing with nobody in it is a seat held at a table that is being made: one nobody arrived at does not linger
    for (const [key, e] of all) (now - e.at < (e.players === 0 ? HELD_MS : STALE_MS) ? fresh.push(e) : old.push(key))
    if (old.length) await this.ctx.storage.delete(old)
    fresh.sort((a, b) => b.at - a.at)
    // an open game: the table of this kind to sit at, or a new one under the code offered. Found and held in one step,
    // so two people who ask at the same moment are seated together
    if (url.pathname === '/seat') {
      const q = queueOf(url.searchParams.get('queue')), code = url.searchParams.get('fresh') ?? ''
      if (!q) return Response.json({ error: 'no such game' }, { status: 404 })
      if (!ROOM_CODE.test(code)) return Response.json({ error: 'bad code' }, { status: 400 })
      const found = seatAt(fresh, q.id, (url.searchParams.get('skip') ?? '').split(',').filter(c => ROOM_CODE.test(c)))
      if (found) return Response.json({ code: found, made: false })
      // a room already listed under that code keeps its listing: the one asking tries another code
      if (all.has(`r:${code}`)) return Response.json({ error: 'taken' }, { status: 409 })
      const entry: Listing = { code, host: '', players: 0, people: 0, seats: q.seats, map: 'hills', teams: !!q.teams, mode: q.mode === 'day' ? modeOfDay(dayOf(now)) : 'classic', rounds: q.rounds, custom: false, queue: q.id }
      await this.ctx.storage.put(`r:${code}`, { ...entry, at: now })
      return Response.json({ code, made: true })
    }
    // quick match: the room to join, if any
    if (url.pathname === '/pick') {
      const points = url.searchParams.get('points')
      // an open game fills by its own door, and a held seat is not yet a room
      return Response.json({ code: pickRoom(fresh.filter(e => !e.queue), (url.searchParams.get('skip') ?? '').split(',').filter(Boolean), points === null ? undefined : Number(points)) })
    }
    return Response.json({ rooms: shown(fresh, MAX_LISTED).map(({ at: _at, ...e }) => e) })
  }
}
