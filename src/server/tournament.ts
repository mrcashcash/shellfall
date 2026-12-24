import { DurableObject } from 'cloudflare:workers'
import { makeRng } from '../shared/rng'
import { FORFEIT_MS, forfeits, joinCup, newCup, resultCup, startCup, viewCup, type Cup, type Opening } from '../shared/tournament'
import { publicName } from './core'
import { randomCode, type Env } from './index'

const KEY = 'cup'
/** a tournament nobody finishes is forgotten after a day */
const LIFE_MS = 24 * 3600_000
const ID = /^[0-9a-f]{16}$/
const cleanName = (s: unknown) => publicName(String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Player')

/** One knock-out tournament: sign-up, the draw, a room for every duel, and who went through. */
export class Tournament extends DurableObject<Env> {
  private async cup(): Promise<Cup | null> {
    return (await this.ctx.storage.get<Cup>(KEY)) ?? null
  }

  /** Creates the rooms for newly ready duels, each open only to its two players. */
  private async openRooms(c: Cup, list: Opening[]): Promise<void> {
    await Promise.all(list.map(o => this.env.ROOM.get(this.env.ROOM.idFromName(o.room)).fetch(`https://room/create?code=${o.room}`, {
      method: 'POST', body: JSON.stringify({ allow: o.players, tournament: { code: c.code, round: o.round, slot: o.slot } }),
    }).catch(() => undefined)))
  }

  private async save(c: Cup): Promise<void> {
    await this.ctx.storage.put(KEY, c)
    // wake to give away duels nobody turned up for, and in the end to clear the tournament away
    await this.ctx.storage.setAlarm(c.status === 'running' ? Date.now() + 30_000 : c.created + LIFE_MS)
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url), q = url.searchParams, now = Date.now()
    const id = q.get('id') ?? ''
    const body = req.method === 'POST' ? ((await req.json().catch(() => ({}))) as Record<string, unknown>) : {}
    const refuse = (why: string, status = 400) => Response.json({ error: why }, { status })

    if (url.pathname === '/create' && req.method === 'POST') {
      if (await this.cup()) return refuse('taken', 409)
      if (!ID.test(id)) return refuse('bad request')
      const c = newCup(q.get('code') ?? '', String(body.title ?? ''), id, cleanName(body.name), now)
      await this.save(c)
      return Response.json({ code: c.code })
    }

    const c = await this.cup()
    if (!c) return refuse('no such tournament', 404)

    if (url.pathname === '/view' && req.method === 'GET') return Response.json(viewCup(c, ID.test(id) ? id : undefined))

    if (url.pathname === '/join' && req.method === 'POST') {
      if (!ID.test(id)) return refuse('bad request')
      const why = joinCup(c, id, cleanName(body.name))
      if (why) return refuse(why, 409)
      await this.save(c)
      return Response.json(viewCup(c, id))
    }

    if (url.pathname === '/start' && req.method === 'POST') {
      const opened = startCup(c, id, makeRng(crypto.getRandomValues(new Uint32Array(1))[0]), randomCode, now)
      if (typeof opened === 'string') return refuse(opened, 409)
      // written down before any room is asked for: a request arriving while those calls are out must see this state
      await this.save(c)
      await this.openRooms(c, opened)
      return Response.json(viewCup(c, id))
    }

    // from a room: one of this tournament's duels has been played
    if (url.pathname === '/result' && req.method === 'POST') {
      const opened = resultCup(c, Number(body.round), Number(body.slot), String(body.winner), randomCode, now)
      if (!opened) return refuse('not a result for this tournament', 409)
      await this.save(c)
      await this.openRooms(c, opened)
      return new Response('ok')
    }
    return refuse('not found', 404)
  }

  async alarm(): Promise<void> {
    const now = Date.now()
    const first = await this.cup()
    if (!first) return
    if (now - first.created >= LIFE_MS) { await this.ctx.storage.deleteAll(); return }
    // ask every overdue room who turned up, before touching the tournament: results may arrive while these calls are out
    const asked = await Promise.all(forfeits(first, now).map(async f => ({
      f, who: await this.env.ROOM.get(this.env.ROOM.idFromName(f.room)).fetch('https://room/who').then(r => (r.ok ? (r.json() as Promise<{ phase: string; here: string[] }>) : null)).catch(() => null),
    })))
    // then read the tournament afresh and apply what was learned, with nothing in between that could let another request in
    const c = await this.cup()
    if (!c) return
    const opened: Opening[] = []
    for (const { f, who } of asked) {
      const duel = c.bracket?.rounds[f.round]?.[f.slot]
      if (!duel || duel.winner !== null || duel.room !== f.room) continue
      // a match that is under way is left to finish, however long it takes
      if (who && who.phase !== 'lobby') { duel.opened = now - FORFEIT_MS + 60_000; continue }
      // otherwise whoever turned up goes through; if neither did, the first name drawn does
      const winner = who?.here.find(p => p === duel.a || p === duel.b) ?? duel.a!
      opened.push(...(resultCup(c, f.round, f.slot, winner, randomCode, now) ?? []))
    }
    await this.ctx.storage.put(KEY, c)
    await this.ctx.storage.setAlarm(c.status === 'running' ? now + 30_000 : c.created + LIFE_MS)
    await this.openRooms(c, opened)
  }
}
