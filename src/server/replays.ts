import { DurableObject } from 'cloudflare:workers'
import { MAX_REPLAY_CHARS, REPLAY_CODE, admitReplay } from '../shared/replay'
import { decodeMap } from '../shared/custommap'
import type { Env } from './index'

/** shared maps kept; the oldest go when there are more */
const MAX_SHARED_MAPS = 300

const ORDER = 'order'
const key = (code: string) => `p:${code}`

/**
 * The shots that ended rounds, kept under short codes so that anyone with a link can watch one. There is one of these.
 * Rooms write to it through the binding; the Worker's public routes only ever read.
 */
export class Replays extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const code = url.searchParams.get('code') ?? ''
    if (!REPLAY_CODE.test(code)) return new Response('no such replay', { status: 404 })

    // drawn maps shared by code live here too, in their own list
    if (url.pathname === '/putmap' && req.method === 'POST') {
      const text = await req.text()
      if (!decodeMap(text)) return new Response('not a map', { status: 400 })
      const { order, dropped } = admitReplay((await this.ctx.storage.get<string[]>('maps')) ?? [], code, MAX_SHARED_MAPS)
      await this.ctx.storage.put({ [`m:${code}`]: text, maps: order })
      if (dropped.length) await this.ctx.storage.delete(dropped.map(c => `m:${c}`))
      return new Response('ok')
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
