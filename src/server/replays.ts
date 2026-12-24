import { DurableObject } from 'cloudflare:workers'
import { MAX_MATCH_REPLAYS, MAX_MATCH_REPLAY_CHARS, MAX_REPLAY_CHARS, REPLAY_CODE, admitReplay } from '../shared/replay'
import { MAP_LIFE_MS, admitMap, clearReports, decodeMap, mapName, publicMaps, reportedAway, reportedMaps, vote, type SharedMap } from '../shared/custommap'
import { hit, prune } from '../shared/limit'
import type { Env } from './index'

const ORDER = 'order'
const key = (code: string) => `p:${code}`
// whole matches: the same kind of code, their own list and their own keys
const MATCH_ORDER = 'matchorder'
const matchKey = (code: string) => `w:${code}`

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
    // for the operator's page only: the Worker checks the key before it asks
    if (url.pathname === '/reported' && req.method === 'GET') {
      return Response.json({ maps: reportedMaps((await this.ctx.storage.get<SharedMap[]>('mapindex')) ?? []) }, { headers: { 'cache-control': 'no-store' } })
    }
    if (url.pathname === '/allmaps' && req.method === 'GET') {
      const index = (await this.ctx.storage.get<SharedMap[]>('mapindex')) ?? []
      const maps = index.map(m => ({ code: m.code, owner: m.owner, name: m.name ?? '', likes: m.likes ?? 0, reports: (m.reports ?? 0) - (m.forgiven ?? 0), at: m.at, hidden: !!m.name && reportedAway(m) }))
        .sort((a, b) => Number(b.hidden) - Number(a.hidden) || b.reports - a.reports || b.at - a.at).slice(0, 300)
      return Response.json({ maps, total: index.length, replays: ((await this.ctx.storage.get<string[]>(ORDER)) ?? []).length, matches: ((await this.ctx.storage.get<string[]>(MATCH_ORDER)) ?? []).length }, { headers: { 'cache-control': 'no-store' } })
    }
    // a counter others ask before letting the public make something: so many per key per hour. Kept in memory only
    if (url.pathname === '/allow') {
      const key = url.searchParams.get('key') ?? '', r = hit(this.hits.get(key) ?? [], Date.now(), Number(url.searchParams.get('max')) || 1, 3600_000)
      this.hits.set(key, r.times)
      // forget addresses that have gone quiet; never wipe the lot, or a flood of new keys would reset everyone's count
      if (this.hits.size > 4000) prune(this.hits, Date.now(), 3600_000, 3000)
      return new Response(r.ok ? 'ok' : 'slow down', { status: r.ok ? 200 : 429 })
    }
    // its codes come in the body, so it stands before the check on the code in the address
    // a kept match is taken away again: a player in it asked for their records to be erased
    if (url.pathname === '/dropmatch' && req.method === 'POST') {
      // all of them at once, or none: the caller keeps its list until this says ok
      const gone = new Set(((await req.json().catch(() => [])) as unknown[]).filter((c): c is string => typeof c === 'string' && REPLAY_CODE.test(c)))
      await this.ctx.storage.transaction(async txn => {
        const order = (await txn.get<string[]>(MATCH_ORDER)) ?? []
        const keys = [...gone].map(matchKey)
        for (let i = 0; i < keys.length; i += 128) await txn.delete(keys.slice(i, i + 128))
        if (order.some(c => gone.has(c))) await txn.put(MATCH_ORDER, order.filter(c => !gone.has(c)))
      })
      return new Response('ok')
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
        // at most 41 maps go at once (see LAPSE_BATCH), three keys each: inside what one delete may take
        if (dropped.length) await txn.delete(dropped.flatMap(c => [`m:${c}`, `l:${c}`, `r:${c}`]).slice(0, 128))
        await txn.put({ [`m:${code}`]: text, mapindex: index })
      })
      return new Response('ok')
    }
    // a like or a report on a listed map: one a person
    if (url.pathname === '/vote' && req.method === 'POST') {
      const kind = url.searchParams.get('kind') === 'report' ? 'report' : 'like'
      // A voter is their network address, scrambled with a secret only this store holds and with the map's code: the list cannot be
      // turned back into addresses by trying them all, and the same person is a different entry on every map.
      const net = (await req.text()).slice(0, 64)
      if (!net) return new Response('who is voting?', { status: 400 })
      let secret = await this.ctx.storage.get<string>('votesecret')
      if (!secret) { secret = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join(''); await this.ctx.storage.put('votesecret', secret) }
      const mac = await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(`${code}:${net}`))
      const who = [...new Uint8Array(mac)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('')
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
    // the operator's verdict on a reported map
    if (url.pathname === '/settle' && req.method === 'POST') {
      const index = (await this.ctx.storage.get<SharedMap[]>('mapindex')) ?? []
      if (!index.some(m => m.code === code)) return new Response('no such map', { status: 404 })
      if (url.searchParams.get('verdict') === 'keep') await this.ctx.storage.put({ mapindex: clearReports(index, code) })
      else {
        await this.ctx.storage.transaction(async txn => {
          await txn.delete([`m:${code}`, `l:${code}`, `r:${code}`])
          await txn.put({ mapindex: index.filter(m => m.code !== code) })
        })
      }
      return new Response('ok')
    }
    if (url.pathname === '/getmap' && req.method === 'GET') {
      // only a map still on the books is served: one that lapsed is gone even if a stray copy were left behind
      const known = ((await this.ctx.storage.get<SharedMap[]>('mapindex')) ?? []).find(m => m.code === code)
      const text = known && Date.now() - known.at <= MAP_LIFE_MS ? await this.ctx.storage.get<string>(`m:${code}`) : undefined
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

    // a whole match, kept because a player in it asked: the newest few, the oldest making way
    if (url.pathname === '/putmatch' && req.method === 'POST') {
      const text = await req.text()
      if (text.length === 0 || text.length > MAX_MATCH_REPLAY_CHARS) return new Response('too big', { status: 413 })
      const { order, dropped } = admitReplay((await this.ctx.storage.get<string[]>(MATCH_ORDER)) ?? [], code, MAX_MATCH_REPLAYS)
      await this.ctx.storage.transaction(async txn => {
        if (dropped.length) await txn.delete(dropped.map(matchKey))
        await txn.put({ [matchKey(code)]: text, [MATCH_ORDER]: order })
      })
      return new Response('ok')
    }

    if (url.pathname === '/get' && req.method === 'GET') {
      // one address for both kinds: a round's last shot, or a whole match
      const text = (await this.ctx.storage.get<string>(key(code))) ?? (await this.ctx.storage.get<string>(matchKey(code)))
      if (!text) return new Response('no such replay', { status: 404 })
      return new Response(text, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' } })
    }
    return new Response('not found', { status: 404 })
  }
}
