import { DurableObject } from 'cloudflare:workers'
import type { Listing, Live } from './core'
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
    // every room in use, open or not, for the operator's page: rooms report here as they change and when they go
    if (url.pathname === '/track' && req.method === 'POST') {
      const body = (await req.json()) as { code: string; live: Live | null }
      if (body.live) await this.ctx.storage.put(`a:${body.code}`, { ...body.live, at: Date.now() })
      else await this.ctx.storage.delete(`a:${body.code}`)
      return new Response('ok')
    }
    if (url.pathname === '/live') {
      const all = await this.ctx.storage.list<Live & { at: number }>({ prefix: 'a:' })
      // a room with no news for a day has gone without saying so
      const gone = [...all].filter(([, e]) => Date.now() - e.at > 86_400_000).map(([key]) => key)
      if (gone.length) await this.ctx.storage.delete(gone.slice(0, 128))
      return Response.json({ rooms: [...all.values()].filter(e => Date.now() - e.at <= 86_400_000).sort((a, b) => b.at - a.at).slice(0, url.searchParams.has('all') ? undefined : 300) }, { headers: { 'cache-control': 'no-store' } })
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
