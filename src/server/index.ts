import { MAP_CHARS, mapName } from '../shared/custommap'
import { publicName } from './core'
import { netKey } from '../shared/limit'
import { isKeeper } from './keeper'
import { REPLAY_CODE, randomReplayCode } from '../shared/replay'
import { Directory } from './directory'
import { Records } from './records'
import { Replays } from './replays'
import { Room } from './room'
import { Tournament } from './tournament'

export { Directory, Records, Replays, Room, Tournament }

export interface Env {
  ROOM: DurableObjectNamespace<Room>
  DIRECTORY: DurableObjectNamespace<Directory>
  REPLAYS: DurableObjectNamespace<Replays>
  RECORDS: DurableObjectNamespace<Records>
  TOURNAMENT: DurableObjectNamespace<Tournament>
  ASSETS: Fetcher
  /** the operator's secret, for the page that looks after reported maps; without it that page is shut */
  KEEPER_KEY?: string
}

// no I or O, so a code read aloud is never ambiguous
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const CODE = /^[A-HJ-NP-Z]{5}$/

export function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5))
  return [...bytes].map(b => LETTERS[b % LETTERS.length]).join('')
}

/** Players are known by a hash of the secret token their browser holds. */
export async function playerId(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('')
}

/** True if this address may make another of `kind` this hour. */
async function allowed(env: Env, req: Request, kind: string, max: number): Promise<boolean> {
  // an IPv6 customer holds a whole /64 and could send each request from a new address in it: count the /64 as one
  const ip = netKey(req.headers.get('cf-connecting-ip') ?? 'local')
  const res = await env.REPLAYS.get(env.REPLAYS.idFromName('main')).fetch(`https://replays/allow?key=${encodeURIComponent(`${kind}:${ip}`)}&max=${max}`)
  return res.ok
}

const room = (env: Env, code: string) => env.ROOM.get(env.ROOM.idFromName(code))

/** The most a browser may send in one request. Nothing real is large: the biggest is a drawn map, about 22 kB. */
const MAX_BODY = 64_000

/** A request's body as JSON, or null. It is counted as it arrives and dropped the moment it is too long, whatever its headers claimed. */
async function bodyOf(req: Request): Promise<unknown> {
  if (!req.body) return null
  const reader = req.body.getReader(), parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BODY) { await reader.cancel().catch(() => {}); return null }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const p of parts) { all.set(p, at); at += p.byteLength }
  try { return JSON.parse(new TextDecoder().decode(all)) } catch { return null }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const parts = url.pathname.split('/').filter(Boolean)

    // quick match: the code of an open room with a seat, or of a new public room
    if (parts[0] === 'api' && parts[1] === 'quick' && req.method === 'POST') {
      if (!(await allowed(env, req, 'quick', 120))) return Response.json({ error: 'too many, try later' }, { status: 429 })
      const body = (await bodyOf(req)) as { skip?: unknown } | null
      const skip = Array.isArray(body?.skip) ? body.skip.filter((c): c is string => typeof c === 'string' && CODE.test(c)).slice(0, 5) : []
      const found = (await (await env.DIRECTORY.get(env.DIRECTORY.idFromName('main')).fetch(`https://dir/pick?skip=${skip.join(',')}`)).json()) as { code: string | null }
      if (found.code) return Response.json({ code: found.code, made: false })
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomCode()
        const res = await room(env, code).fetch(`https://room/create?code=${code}&open=1`)
        if (res.ok) return Response.json({ code, made: true })
      }
      return Response.json({ error: 'could not create a room' }, { status: 503 })
    }
    if (parts[0] === 'api' && parts[1] === 'rooms') {
      if (req.method === 'POST' && parts.length === 2) {
        // every room is storage and a timer until it empties: an address gets a generous number an hour, not an endless one
        if (!(await allowed(env, req, 'room', 90))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        for (let attempt = 0; attempt < 5; attempt++) {
          const code = randomCode()
          const res = await room(env, code).fetch(`https://room/create?code=${code}`)
          if (res.ok) return Response.json({ code })
        }
        return Response.json({ error: 'could not create a room' }, { status: 503 })
      }
      // the open lobbies anyone may join
      if (req.method === 'GET' && parts.length === 2) return env.DIRECTORY.get(env.DIRECTORY.idFromName('main')).fetch('https://dir/list')
      if (req.method === 'GET' && parts.length === 3) {
        const code = parts[2].toUpperCase()
        if (!CODE.test(code)) return Response.json({ exists: false })
        return room(env, code).fetch('https://room/exists')
      }
      // a player asks for the match they have just finished to be kept whole, for anyone with the link to watch.
      // Who is asking is proved by their token, in the body and never in an address; the room knows them by its hash
      if (req.method === 'POST' && parts.length === 4 && parts[3] === 'replay') {
        const code = parts[2].toUpperCase()
        const body = (await bodyOf(req)) as { token?: unknown } | null
        if (!body || typeof body.token !== 'string' || body.token.length < 16 || body.token.length > 64) return Response.json({ error: 'bad request' }, { status: 400 })
        if (!CODE.test(code)) return Response.json({ error: 'no such room' }, { status: 404 })
        if (!(await allowed(env, req, 'matchreplay', 20))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        return room(env, code).fetch(`https://room/keepmatch?who=${await playerId(body.token)}`, { method: 'POST' })
      }
      return new Response('not found', { status: 404 })
    }

    // a kept replay, by its code. Reading only: replays are written by rooms, never from here
    if (parts[0] === 'api' && parts[1] === 'replay') {
      const code = (parts[2] ?? '').toUpperCase()
      if (req.method !== 'GET' || parts.length !== 3 || !REPLAY_CODE.test(code)) return Response.json({ error: 'no such replay' }, { status: 404 })
      const res = await env.REPLAYS.get(env.REPLAYS.idFromName('main')).fetch(`https://replays/get?code=${code}`)
      return res.ok ? res : Response.json({ error: 'no such replay' }, { status: 404 })
    }

    // drawn maps, shared by code: anyone may add one (it is checked to be a map and nothing else) or fetch one
    if (parts[0] === 'api' && parts[1] === 'maps') {
      const store = env.REPLAYS.get(env.REPLAYS.idFromName('main'))
      if (req.method === 'POST' && parts.length === 2) {
        // a shared map has an owner (each may keep a few) and uploads are counted per address
        const body = (await bodyOf(req)) as { token?: unknown; data?: unknown; name?: unknown } | null
        if (!body || typeof body.token !== 'string' || body.token.length < 16 || body.token.length > 64) return Response.json({ error: 'bad request' }, { status: 400 })
        if (typeof body.data !== 'string' || body.data.length !== MAP_CHARS) return Response.json({ error: 'that is not a map' }, { status: 400 })
        if (!(await allowed(env, req, 'map', 10))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        const code = randomReplayCode()
        // a name lists the map for everyone to browse; one the name filter dislikes is shared by code only
        const raw = typeof body.name === 'string' ? body.name.slice(0, 80) : '', named = mapName(raw)
        // judged as typed, before the punctuation is taken out, so a link cannot slip through as plain words
        const listed = named && publicName(raw) === raw && publicName(named) === named ? named : null
        const res = await store.fetch(`https://replays/putmap?code=${code}&owner=${await playerId(body.token)}${listed ? `&name=${encodeURIComponent(listed)}` : ''}`, { method: 'POST', body: body.data })
        return res.ok ? Response.json({ code, listed: !!listed }) : Response.json({ error: res.status === 507 ? 'no room for more maps' : 'that is not a map' }, { status: res.status === 507 ? 507 : 400 })
      }
      if (req.method === 'GET' && parts.length === 2) return store.fetch(`https://replays/maps?sort=${url.searchParams.get('sort') === 'liked' ? 'liked' : 'new'}`)
      const code = (parts[2] ?? '').toUpperCase()
      if (req.method === 'POST' && parts.length === 4 && (parts[3] === 'like' || parts[3] === 'report') && REPLAY_CODE.test(code)) {
        const body = (await bodyOf(req)) as { token?: unknown } | null
        if (!body || typeof body.token !== 'string' || body.token.length < 16 || body.token.length > 64) return Response.json({ error: 'bad request' }, { status: 400 })
        if (!(await allowed(env, req, 'vote', 60))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        // a browser can make itself a new key whenever it likes, so a vote is counted by the network it comes from: one a map per address
        // The address goes to the store in the body and is never kept: the store keeps only a keyed scramble of it.
        const res = await store.fetch(`https://replays/vote?code=${code}&kind=${parts[3]}`, { method: 'POST', body: netKey(req.headers.get('cf-connecting-ip') ?? 'local') })
        return res.ok ? res : Response.json({ error: 'no such map' }, { status: 404 })
      }
      if (req.method !== 'GET' || parts.length !== 3 || !REPLAY_CODE.test(code)) return Response.json({ error: 'no such map' }, { status: 404 })
      const res = await store.fetch(`https://replays/getmap?code=${code}`)
      return res.ok ? res : Response.json({ error: 'no such map' }, { status: 404 })
    }

    // the operator's page (public/keeper.html): see what was reported, and keep it or take it down
    if (parts[0] === 'api' && parts[1] === 'keeper') {
      const none = () => Response.json({ error: 'not found' }, { status: 404 })
      if (!env.KEEPER_KEY) return none()
      if (!(await allowed(env, req, 'keeper', 300))) return Response.json({ error: 'too many, try later' }, { status: 429 })
      if (!(await isKeeper(env.KEEPER_KEY, req.headers.get('authorization')))) return Response.json({ error: 'wrong key' }, { status: 401 })
      const store = env.REPLAYS.get(env.REPLAYS.idFromName('main')), code = (parts[3] ?? '').toUpperCase()
      if (req.method === 'GET' && parts.length === 3 && parts[2] === 'maps') return store.fetch('https://replays/reported')
      if (req.method === 'POST' && parts.length === 5 && parts[2] === 'maps' && REPLAY_CODE.test(code) && (parts[4] === 'keep' || parts[4] === 'remove')) {
        const res = await store.fetch(`https://replays/settle?code=${code}&verdict=${parts[4]}`, { method: 'POST' })
        return res.ok ? Response.json({ ok: true }) : none()
      }
      return none()
    }

    // tournaments: make one, sign up, start it (the host), or look at the draw
    if (parts[0] === 'api' && parts[1] === 'tournaments') {
      const body = req.method === 'POST' ? ((await bodyOf(req)) as { token?: unknown; name?: unknown; title?: unknown } | null) : null
      // who is asking is proved by the secret token their browser holds, sent in the body and never in an address
      const token = body?.token
      const id = typeof token === 'string' && token.length >= 16 && token.length <= 64 ? await playerId(token) : ''
      const cup = (code: string) => env.TOURNAMENT.get(env.TOURNAMENT.idFromName(code))
      const pass = (b: unknown) => ({ method: 'POST', body: JSON.stringify(b) })
      if (req.method === 'POST' && parts.length === 2) {
        if (!id) return Response.json({ error: 'bad request' }, { status: 400 })
        if (!(await allowed(env, req, 'cup', 6))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        for (let attempt = 0; attempt < 5; attempt++) {
          const code = randomCode()
          const res = await cup(code).fetch(`https://cup/create?code=${code}&id=${id}`, pass({ name: body?.name, title: body?.title }))
          if (res.ok) return res
        }
        return Response.json({ error: 'could not create a tournament' }, { status: 503 })
      }
      const code = (parts[2] ?? '').toUpperCase()
      if (!CODE.test(code)) return Response.json({ error: 'no such tournament' }, { status: 404 })
      if (req.method === 'GET' && parts.length === 3) return cup(code).fetch('https://cup/view')
      // the same draw, with where the asker plays next
      if (req.method === 'POST' && parts.length === 4 && parts[3] === 'view') return cup(code).fetch(`https://cup/view?id=${id}`)
      if (req.method === 'POST' && parts.length === 4 && (parts[3] === 'join' || parts[3] === 'start')) {
        if (!id) return Response.json({ error: 'bad request' }, { status: 400 })
        return cup(code).fetch(`https://cup/${parts[3]}?id=${id}`, pass({ name: body?.name }))
      }
      return Response.json({ error: 'not found' }, { status: 404 })
    }

    // the record books. Reading is open; rooms do the writing; a player may erase their own entries
    if (parts[0] === 'api' && ['leaderboard', 'daily', 'profile', 'forget'].includes(parts[1])) {
      const books = env.RECORDS.get(env.RECORDS.idFromName('main'))
      if (req.method === 'GET' && parts[1] === 'leaderboard' && parts.length === 2) return books.fetch(`https://records/board?span=${['week', 'season'].includes(url.searchParams.get('span') ?? '') ? url.searchParams.get('span') : 'all'}`)
      if (req.method === 'GET' && parts[1] === 'daily' && parts.length === 3 && /^(\d{4}-\d{2}-\d{2}|wk-\d{4,5})$/.test(parts[2])) return books.fetch(`https://records/daily?day=${parts[2]}`)
      if (req.method === 'GET' && parts[1] === 'profile' && parts.length === 3 && /^[0-9a-f]{16}$/.test(parts[2])) return books.fetch(`https://records/profile?id=${parts[2]}`)
      if (req.method === 'POST' && parts[1] === 'forget' && parts.length === 2) {
        // proof of who is asking is the secret token only that browser holds; the books know players by its hash
        const body = (await bodyOf(req)) as { token?: unknown } | null
        if (!body || typeof body.token !== 'string' || body.token.length < 16 || body.token.length > 64) return Response.json({ error: 'bad request' }, { status: 400 })
        return books.fetch(`https://records/forget?id=${await playerId(body.token)}`, { method: 'POST' })
      }
      return Response.json({ error: 'not found' }, { status: 404 })
    }

    if (parts[0] === 'ws' && parts.length === 2) {
      const code = parts[1].toUpperCase()
      if (!CODE.test(code)) return new Response('no such room', { status: 404 })
      // a generous allowance for real play and reconnecting; it stops one address opening connections without end
      if (!(await allowed(env, req, 'ws', 300))) return new Response('too many connections, try later', { status: 429 })
      return room(env, code).fetch(req)
    }

    return env.ASSETS.fetch(req)
  },
} satisfies ExportedHandler<Env>
