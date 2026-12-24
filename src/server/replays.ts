import { DurableObject } from 'cloudflare:workers'
import { MAX_REPLAY_CHARS, REPLAY_CODE, admitReplay } from '../shared/replay'
import { admitMap, decodeMap, mapName, publicMaps, vote, type SharedMap } from '../shared/custommap'
import { hit, prune } from '../shared/limit'
import type { Env } from './index'

const ORDER = 'order'
const key = (code: string) => `p:${code}`

/**
 * The shots that ended rounds, kept under short codes so that anyone with a link can watch one. There is one of these.
 * Rooms write to it through the binding; the Worker's public routes only ever read.
 */
export class Replays extends DurableObject<Env> {
  private hits = new Map<string, number[]>()

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const code = url.searchParams.get('code') ?? ''
    // the maps their makers listed for everyone
    if (url.pathname === '/maps' && req.method === 'GET') {
      return Response.json({ maps: publicMaps((await this.ctx.storage.get<SharedMap[]>('mapindex')) ?? [], url.searchParams.get('sort') === 'liked' ? 'liked' : 'new') })
    }
    // a counter others ask before letting the public make something: so many per key per hour. Kept in memory only
    if (url.pathname === '/allow') {
      const key = url.searchParams.get('key') ?? '', r = hit(this.hits.get(key) ?? [], Date.now(), Number(url.searchParams.get('max')) || 1, 3600_000)
      this.hits.set(key, r.times)
      // forget addresses that have gone quiet; never wipe the lot, or a flood of new keys would reset everyone's count
      if (this.hits.size > 4000) prune(this.hits, Date.now(), 3600_000, 3000)
      return new Response(r.ok ? 'ok' : 'slow down', { status: r.ok ? 200 : 429 })
    }
    if (!REPLAY_CODE.test(code)) return new Response('no such replay', { status: 404 })

    // drawn maps shared by code live here too, in their own list
    if (url.pathname === '/putmap' && req.method === 'POST') {
      const text = await req.text()
      if (!decodeMap(text)) return new Response('not a map', { status: 400 })
      const owner = url.searchParams.get('owner') ?? ''
      if (!/^[0-9a-f]{16}$/.test(owner)) return new Response('who is sharing?', { status: 400 })
      // a name means its maker wants it on the list for everyone
      const { index, dropped, refused } = admitMap((await this.ctx.storage.get<SharedMap[]>('mapindex')) ?? [], owner, code, Date.now(), undefined, mapName(url.searchParams.get('name')) ?? undefined)
      if (refused) return new Response('full', { status: 507 })
      // one transaction, so the index never names a map that is gone or forgets one that is still stored
      await this.ctx.storage.transaction(async txn => {
        if (dropped.length) await txn.delete(dropped.slice(0, 40).flatMap(c => [`m:${c}`, `l:${c}`, `r:${c}`]))
        await txn.put({ [`m:${code}`]: text, mapindex: index })
      })
      return new Response('ok')
    }
    // a like or a report on a listed map: one a person
    if (url.pathname === '/vote' && req.method === 'POST') {
      const kind = url.searchParams.get('kind') === 'report' ? 'report' : 'like', who = url.searchParams.get('who') ?? ''
      if (!/^[0-9a-f]{16}$/.test(who)) return new Response('who is voting?', { status: 400 })
      const index = (await this.ctx.storage.get<SharedMap[]>('mapindex')) ?? []
      const map = index.find(m => m.code === code && m.name)
      if (!map) return new Response('no such map', { status: 404 })
      const key = `${kind === 'like' ? 'l' : 'r'}:${code}`
      const { voters, added } = vote((await this.ctx.storage.get<string[]>(key)) ?? [], who)
      if (added) {
        if (kind === 'like') map.likes = voters.length
        else map.reports = voters.length
        await this.ctx.storage.put({ [key]: voters, mapindex: index })
      }
      return Response.json({ likes: map.likes ?? 0 })
    }
    if (url.pathname === '/getmap' && req.method === 'GET') {
      const text = await this.ctx.storage.get<string>(`m:${code}`)
      return text ? Response.json({ data: text }, { headers: { 'cache-control': 'public, max-age=300' } }) : new Response('no such map', { status: 404 })
    }

    if (url.pathname === '/put' && req.method === 'POST') {
      const text = await req.text()
      if (text.length === 0 || text.length > MAX_REPLAY_CHARS) return new Response('too big', { status: 413 })
      // codes already on the list keep their place; the oldest go once there are too many
      const { order, dropped } = admitReplay((await this.ctx.storage.get<string[]>(ORDER)) ?? [], code)
      await this.ctx.storage.put({ [key(code)]: text, [ORDER]: order })
      if (dropped.length) await this.ctx.storage.delete(dropped.map(key))
      return new Response('ok')
    }

    if (url.pathname === '/get' && req.method === 'GET') {
      const text = await this.ctx.storage.get<string>(key(code))
      if (!text) return new Response('no such replay', { status: 404 })
      return new Response(text, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' } })
    }
    return new Response('not found', { status: 404 })
  }
}
