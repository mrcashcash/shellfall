import { DurableObject } from 'cloudflare:workers'
import type { Listing } from './core'
import type { Env } from './index'
import { pickRoom } from '../shared/quick'

/** how long a room stays listed without news from it */
const STALE_MS = 30 * 60_000
const MAX_LISTED = 30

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
    const all = await this.ctx.storage.list<Listing & { at: number }>({ prefix: 'r:' })
    const now = Date.now(), fresh: (Listing & { at: number })[] = [], old: string[] = []
    for (const [key, e] of all) (now - e.at < STALE_MS ? fresh.push(e) : old.push(key))
    if (old.length) await this.ctx.storage.delete(old)
    fresh.sort((a, b) => b.at - a.at)
    // quick match: the room to join, if any
    if (url.pathname === '/pick') return Response.json({ code: pickRoom(fresh, (url.searchParams.get('skip') ?? '').split(',').filter(Boolean)) })
    return Response.json({ rooms: fresh.slice(0, MAX_LISTED).map(({ at: _at, ...e }) => e) })
  }
}
