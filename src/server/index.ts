import { dayOf } from '../shared/daily'
import { missionView } from '../shared/missions'
import { roomLevel } from '../shared/quick'
import { mayJoin, queueOf } from '../shared/queue'
import { friendLists, mayAdd, shownName } from '../shared/friends'
import { levelOf } from '../shared/level'
import { CLUB_ID } from '../shared/clubs'
import { MAP_CHARS, mapName } from '../shared/custommap'
import { publicName } from './core'
import { netKey } from '../shared/limit'
import { REPLAY_CODE, randomReplayCode } from '../shared/replay'
import { Accounts } from './accounts'
import { Directory } from './directory'
import { Records } from './records'
import { Replays } from './replays'
import { Room } from './room'
import { Tournament } from './tournament'

export { Accounts, Directory, Records, Replays, Room, Tournament }

export interface Env {
  ROOM: DurableObjectNamespace<Room>
  DIRECTORY: DurableObjectNamespace<Directory>
  REPLAYS: DurableObjectNamespace<Replays>
  RECORDS: DurableObjectNamespace<Records>
  TOURNAMENT: DurableObjectNamespace<Tournament>
  ASSETS: Fetcher
  ACCOUNTS: DurableObjectNamespace<Accounts>
  /** the deployment's secret: the password of the built-in `admin` account. Without it only admins made in the panel can get in */
  ADMIN_PASSWORD?: string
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
/** what may be asked of one club by POST */
const CLUB_OPS = ['join', 'leave', 'answer', 'kick', 'role', 'settings', 'mine', 'room', 'board', 'post', 'unpost', 'invite', 'uninvite', 'refuse']

/** The most a browser may send in one request. Nothing real is large: the biggest is a drawn map, about 22 kB. */
const MAX_BODY = 64_000

/** A request's body as JSON, or null. It is counted as it arrives and dropped the moment it is too long, whatever its headers claimed. */
async function bodyOf(req: Request, most = MAX_BODY): Promise<unknown> {
  if (!req.body) return null
  const reader = req.body.getReader(), parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > most) { await reader.cancel().catch(() => {}); return null }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const p of parts) { all.set(p, at); at += p.byteLength }
  try { return JSON.parse(new TextDecoder().decode(all)) } catch { return null }
}

const accounts = (env: Env) => env.ACCOUNTS.get(env.ACCOUNTS.idFromName('main'))
const bearer = (req: Request): string | null => { const h = req.headers.get('authorization'); return h?.startsWith('Bearer ') ? h.slice(7) : null }
const goodToken = (t: unknown): t is string => typeof t === 'string' && t.length >= 16 && t.length <= 64

/**
 * Who a request comes from: the account its session belongs to, or else the guest its browser's key makes it.
 * Empty for nobody: no key, a session that is no longer good, or someone who is banned.
 */
async function whoIs(env: Env, body: { token?: unknown; session?: unknown } | null): Promise<string> {
  if (!body || !goodToken(body.token)) return ''
  return accounts(env).identify(body.session ?? null, await playerId(body.token)).catch(() => '')
}

/** False while the operator has stopped new rooms being made. If the accounts cannot be asked, rooms stay open. */
const roomsOpen = (env: Env): Promise<boolean> => accounts(env).status().then(s => s.rooms, () => true)
const shut = () => Response.json({ error: 'closed for now' }, { status: 503 })
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } })

/**
 * The operator's panel (public/admin.html). Every request carries the session of an admin or a moderator; anything else
 * is told nothing. A moderator sees everything and keeps order; accounts, money, ratings and settings are an admin's.
 */
async function admin(req: Request, env: Env, url: URL, parts: string[]): Promise<Response> {
  const none = () => json({ error: 'not found' }, 404)
  if (!(await allowed(env, req, 'admin', 2000))) return json({ error: 'too many, try later' }, 429)
  const session = bearer(req), book = accounts(env)
  const post = req.method === 'POST', get = req.method === 'GET'
  const body = post ? (((await bodyOf(req)) ?? {}) as Record<string, unknown>) : {}
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  /** an action on the accounts themselves: they check the session and write the log */
  const ask = async (op: string, arg: Parameters<Accounts['adminDo']>[2] = {}) => {
    const got = await book.adminDo(session, op, arg)
    if (!got) return json({ error: 'not an admin' }, 401)
    return json(got, 'ok' in got && !got.ok ? 400 : 200)
  }
  /** an action somewhere else: checked here first, and written in the log when it changes something */
  const may = (what?: string, need: 'mod' | 'admin' = 'mod') => book.isAdmin(session, what, need)
  const denied = () => json({ error: 'not an admin' }, 401)
  const records = env.RECORDS.get(env.RECORDS.idFromName('main')), store = env.REPLAYS.get(env.REPLAYS.idFromName('main')), dir = env.DIRECTORY.get(env.DIRECTORY.idFromName('main'))
  const id = str(parts[3]), ID = /^[0-9a-f]{16}$/
  /** whoever this is, they are put out of every room they are in */
  /** something every live room is told, a few dozen at a time */
  const everyRoom = async (path: string) => {
    const live = (await (await dir.fetch('https://dir/live?all=1')).json().catch(() => ({ rooms: [] }))) as { rooms: { code: string }[] }
    for (let i = 0; i < live.rooms.length; i += 40) await Promise.all(live.rooms.slice(i, i + 40).map(r => room(env, r.code).fetch(`https://room/${path}`, { method: 'POST' }).catch(() => undefined)))
  }
  // a room that is missed still asks the accounts again before its next match
  const kick = (who: string, why: 'banned' | 'session') => everyRoom(`kick?id=${who}&why=${why}`)

  switch (parts[2]) {
    case 'overview': {
      if (!get) return none()
      const mine = await book.adminDo(session, 'counts', {})
      if (!mine) return denied()
      const [players, live, maps] = await Promise.all([records.fetch('https://records/admin/stats').then(r => r.json()), dir.fetch('https://dir/live').then(r => r.json()), store.fetch('https://replays/allmaps').then(r => r.json())]) as [object, { rooms: { people: number; phase: string }[] }, { maps: { reports: number }[]; total: number; replays: number; matches: number }]
      return json({ ...mine, players, rooms: { live: live.rooms.length, playing: live.rooms.filter(r => r.phase !== 'lobby' && r.phase !== 'over').length, people: live.rooms.reduce((n, r) => n + r.people, 0) }, maps: { shared: maps.total, reported: maps.maps.filter(m => m.reports > 0).length, replays: maps.replays, matches: maps.matches } })
    }
    case 'accounts': {
      if (get && parts.length === 3) return ask('list', { q: url.searchParams.get('q') ?? '' })
      if (post && parts.length === 3) return ask('create', { username: body.username, password: body.password, role: body.role })
      if (!ID.test(id)) return none()
      if (get && parts.length === 5 && parts[4] === 'progress') return ask('progress', { id })
      if (get && parts.length === 5 && parts[4] === 'bank') return ask('ledger', { id })
      if (post && parts.length === 4) {
        const res = await ask('change', { id, action: body.action, value: body.value })
        // an account that is deleted takes its place in the record books with it
        if (res.ok && ['delete', 'disable', 'password', 'signout'].includes(String(body.action))) await kick(id, 'session')
        if (res.ok && body.action === 'delete') await forget(env, id).catch(() => undefined)
        return res
      }
      return none()
    }
    case 'players': {
      if (get && parts.length === 3) {
        if (!(await may())) return denied()
        const got = (await (await records.fetch(`https://records/admin/players?q=${encodeURIComponent(url.searchParams.get('q') ?? '')}`)).json()) as { players: { id: string }[] }
        const [names, bans] = await Promise.all([book.adminDo(session, 'names', { ids: got.players.map(p => p.id) }), book.adminDo(session, 'bans', {})])
        const banned = new Set(bans && 'bans' in bans ? bans.bans.map(b => b.id) : []), muted = new Set(bans && 'mutes' in bans ? bans.mutes.map(b => b.id) : []), known = names && 'names' in names ? names.names : {}
        return json({ players: got.players.map(p => ({ ...p, username: known[p.id] ?? null, banned: banned.has(p.id), muted: muted.has(p.id) })) })
      }
      if (!post || parts.length !== 4 || !ID.test(id)) return none()
      if (body.action === 'ban') { const res = await ask('ban', { id, why: body.value, hours: body.hours }); if (res.ok) await kick(id, 'banned'); return res }
      if (body.action === 'unban') return ask('unban', { id })
      if (body.action === 'mute') {
        const got = await book.adminDo(session, 'mute', { id, why: body.value, hours: body.hours })
        if (!got) return denied()
        if ('ok' in got && got.ok) await everyRoom(`mute?id=${id}&until=${got.until ?? 0}`)
        return json(got, 'ok' in got && !got.ok ? 400 : 200)
      }
      if (body.action === 'unmute') { const res = await ask('unmute', { id }); if (res.ok) await everyRoom(`mute?id=${id}&until=0`); return res }
      if (body.action === 'rating') {
        // how sure the game is of the rating may be set with it: left out, it stays as it was
        const rd = typeof body.rd === 'number' && body.rd >= 0 && body.rd <= 350 ? Math.round(body.rd) : null
        if (!(await may(`set rating to ${Number(body.value)}${rd === null ? '' : ` (doubt ${rd})`} for player ${id}`, 'admin'))) return denied()
        return json({ ok: (await records.fetch(`https://records/admin/rating?id=${id}&rating=${Number(body.value)}${rd === null ? '' : `&rd=${rd}`}`, { method: 'POST' })).ok })
      }
      if (body.action === 'xp') {
        if (!(await may(`set experience to ${Number(body.value)} for player ${id}`, 'admin'))) return denied()
        return json({ ok: (await records.fetch(`https://records/admin/xp?id=${id}&xp=${Number(body.value)}`, { method: 'POST' })).ok })
      }
      if (body.action === 'rename') {
        if (!(await may(`renamed player ${id}`))) return denied()
        return json({ ok: (await records.fetch(`https://records/admin/rename?id=${id}&name=${encodeURIComponent(str(body.value))}`, { method: 'POST' })).ok })
      }
      if (body.action === 'erase') {
        if (!(await may(`erased the records of player ${id}`, 'admin'))) return denied()
        return json({ ok: (await forget(env, id)).ok })
      }
      return none()
    }
    case 'bans': return get ? ask('bans') : none()
    case 'reports': {
      if (get && parts.length === 3) return ask('reports')
      return post && parts.length === 4 && /^\d{1,9}$/.test(id) ? ask('settle', { n: Number(id), why: body.what }) : none()
    }
    case 'rooms': {
      if (get && parts.length === 3) return (await may()) ? dir.fetch('https://dir/live') : denied()
      const code = id.toUpperCase()
      if (!CODE.test(code)) return none()
      if (get && parts.length === 4) { if (!(await may())) return denied(); const res = await room(env, code).fetch('https://room/people'); return res.ok ? res : none() }
      if (post && parts.length === 5 && parts[4] === 'kick' && ID.test(str(body.id))) {
        if (!(await may(`removed player ${str(body.id)} from room ${code}`))) return denied()
        return json({ ok: (await room(env, code).fetch(`https://room/kick?id=${str(body.id)}&why=removed`, { method: 'POST' })).ok })
      }
      if (post && parts.length === 5 && parts[4] === 'say' && str(body.text).trim()) {
        if (!(await may(`said to room ${code}: ${str(body.text).trim().slice(0, 80)}`))) return denied()
        return json({ ok: (await room(env, code).fetch('https://room/say', { method: 'POST', body: str(body.text) })).ok })
      }
      if (!post || parts.length !== 5 || parts[4] !== 'close') return none()
      if (!(await may(`closed room ${code}`))) return denied()
      const res = await room(env, code).fetch('https://room/close', { method: 'POST' })
      // a room that had already gone is taken off the list all the same
      if (!res.ok) await dir.fetch('https://dir/track', { method: 'POST', body: JSON.stringify({ code, live: null }) })
      return json({ ok: true })
    }
    case 'matches': return get ? ((await may()) ? records.fetch('https://records/admin/matches') : denied()) : none()
    // crash reports from players' browsers: a moderator may read them, an admin may clear them
    case 'errors': {
      if (get && parts.length === 3) return (await may()) ? records.fetch('https://records/admin/oops') : denied()
      if (post && parts.length === 4 && parts[3] === 'clear') return (await may('cleared the crash reports', 'admin')) ? records.fetch('https://records/admin/oops/clear', { method: 'POST' }) : denied()
      return none()
    }
    case 'maps': {
      if (get && parts.length === 3) return (await may()) ? store.fetch('https://replays/allmaps') : denied()
      const code = id.toUpperCase()
      if (!post || parts.length !== 5 || !REPLAY_CODE.test(code) || (parts[4] !== 'keep' && parts[4] !== 'remove')) return none()
      if (!(await may(parts[4] === 'keep' ? `kept map ${code}` : `removed map ${code}`))) return denied()
      const res = await store.fetch(`https://replays/settle?code=${code}&verdict=${parts[4]}`, { method: 'POST' })
      return res.ok ? json({ ok: true }) : none()
    }
    case 'balance': return get ? ask('balance') : post ? ask('setBalance', { value: body }) : none()
    case 'settings': return post ? ask('status', { status: body }) : none()
    case 'audit': return get ? ask('audit') : none()
    case 'export': {
      if (!get) return none()
      // an admin's alone, and written in the log by the accounts as it is taken
      const mine = await book.adminDo(session, 'export', {})
      if (!mine || !('export' in mine)) return denied()
      const [players, matches] = await Promise.all([records.fetch('https://records/admin/players?all=1').then(r => r.json()), records.fetch('https://records/admin/matches').then(r => r.json())]) as [{ players: unknown[] }, { matches: unknown[] }]
      return json({ ...mine.export, players: players.players, matches: matches.matches })
    }
    case 'daily': {
      if (!get) return none()
      const mine = await book.adminDo(session, 'daily', {})
      if (!mine || !('daily' in mine)) return denied()
      const played = ((await (await records.fetch('https://records/admin/daily')).json()) as { days: Record<string, { matches: number; players: number }> }).days
      // the last thirty days, oldest first, with nothing left out: a day when nothing happened is a day at nought
      const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10))
      return json({ days: days.map(day => ({ day, matches: played[day]?.matches ?? 0, players: played[day]?.players ?? 0, logins: mine.daily[day]?.logins ?? 0, accounts: mine.daily[day]?.accounts ?? 0 })) })
    }
    default: return none()
  }
}

/** Takes a player out of the record books, and takes away the whole matches of theirs that were kept to watch: their name is in those too. */
async function forget(env: Env, id: string): Promise<Response> {
  const res = await env.RECORDS.get(env.RECORDS.idFromName('main')).fetch(`https://records/forget?id=${id}`, { method: 'POST' })
  if (!res.ok) return res
  const { replays } = (await res.json().catch(() => ({ replays: [] }))) as { replays?: unknown }
  const codes = Array.isArray(replays) ? replays.filter((c): c is string => typeof c === 'string' && REPLAY_CODE.test(c)) : []
  if (!codes.length) return new Response('ok')
  // the books keep the list until the store says they are gone, so an erasure that fails here is finished by the next one
  const dropped = await env.REPLAYS.get(env.REPLAYS.idFromName('main')).fetch('https://replays/dropmatch', { method: 'POST', body: JSON.stringify(codes) }).catch(() => null)
  if (!dropped?.ok) return new Response('the kept replays could not be removed, try again', { status: 503 })
  await env.RECORDS.get(env.RECORDS.idFromName('main')).fetch('https://records/dropped', { method: 'POST', body: JSON.stringify(codes) }).catch(() => undefined)
  return new Response('ok')
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const parts = url.pathname.split('/').filter(Boolean)

    // an open game: the code of a table of this kind with a seat left, or of a new one
    if (parts[0] === 'api' && parts[1] === 'queue' && parts.length === 3 && req.method === 'POST') {
      if (!/^[a-z]{1,16}$/.test(parts[2])) return Response.json({ error: 'no such game' }, { status: 404 })
      if (!(await allowed(env, req, 'quick', 120))) return Response.json({ error: 'too many, try later' }, { status: 429 })
      if (!(await roomsOpen(env))) return shut()
      const body = (await bodyOf(req)) as { skip?: unknown; token?: unknown; session?: unknown } | null
      const skip = Array.isArray(body?.skip) ? body.skip.filter((c): c is string => typeof c === 'string' && CODE.test(c)).slice(0, 5) : []
      // a beginners' table: whoever has a rank past it is turned away. Not knowing who asks, or where they stand, lets them sit
      const kind = queueOf(parts[2])
      if (kind?.max !== undefined) {
        const me = await whoIs(env, body).catch(() => null)
        const mine = me ? await env.RECORDS.get(env.RECORDS.idFromName('main')).fetch(`https://records/ranks?ids=${me}`).then(async r => ((await r.json()) as { ranks: Record<string, { placed: boolean; points: number }> }).ranks).catch(() => null) : null
        if (me && !mayJoin(kind, mine?.[me])) return Response.json({ error: 'that table is for beginners' }, { status: 403 })
      }
      const dir = env.DIRECTORY.get(env.DIRECTORY.idFromName('main'))
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomCode()
        // the directory finds the table and holds the new one in a single step, so two who ask at once sit together
        const res = await dir.fetch(`https://dir/seat?queue=${parts[2]}&fresh=${code}&skip=${skip.join(',')}`)
        if (res.status === 404) return Response.json({ error: 'no such game' }, { status: 404 })
        if (!res.ok) continue
        const got = (await res.json()) as { code: string; made: boolean }
        if (!got.made) return Response.json({ code: got.code, made: false })
        if ((await room(env, code).fetch(`https://room/create?code=${code}&queue=${parts[2]}`)).ok) return Response.json({ code, made: true })
        // that code was taken: the seat held under it is given up
        await dir.fetch('https://dir/set', { method: 'POST', body: JSON.stringify({ code, entry: null }) })
      }
      return Response.json({ error: 'could not create a room' }, { status: 503 })
    }
    // quick match: the code of an open room with a seat, or of a new public room
    if (parts[0] === 'api' && parts[1] === 'quick' && req.method === 'POST') {
      if (!(await allowed(env, req, 'quick', 120))) return Response.json({ error: 'too many, try later' }, { status: 429 })
      if (!(await roomsOpen(env))) return shut()
      const body = (await bodyOf(req)) as { skip?: unknown; token?: unknown; session?: unknown } | null
      const skip = Array.isArray(body?.skip) ? body.skip.filter((c): c is string => typeof c === 'string' && CODE.test(c)).slice(0, 5) : []
      // where the one asking stands, so they are seated near their own rank; not knowing only means any room will do
      const me = await whoIs(env, body).catch(() => null)
      const mine = me ? await env.RECORDS.get(env.RECORDS.idFromName('main')).fetch(`https://records/ranks?ids=${me}`).then(async r => ((await r.json()) as { ranks: Record<string, { placed: boolean; points: number }> }).ranks).catch(() => null) : null
      const points = me && mine ? roomLevel([me], mine) : undefined
      const found = (await (await env.DIRECTORY.get(env.DIRECTORY.idFromName('main')).fetch(`https://dir/pick?skip=${skip.join(',')}${points === undefined ? '' : `&points=${points}`}`)).json()) as { code: string | null }
      if (found.code) return Response.json({ code: found.code, made: false })
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomCode()
        const res = await room(env, code).fetch(`https://room/create?code=${code}&open=1`)
        if (res.ok) return Response.json({ code, made: true })
      }
      return Response.json({ error: 'could not create a room' }, { status: 503 })
    }
    // clubs: reading is open. Anything else is asked by someone proved in the body, never in an address; the record books keep the clubs
    if (parts[0] === 'api' && parts[1] === 'clubs') {
      const books = env.RECORDS.get(env.RECORDS.idFromName('main')), id = parts[2] ?? ''
      const none = () => Response.json({ error: 'not found' }, { status: 404 })
      if (req.method === 'GET' && parts.length === 2) return books.fetch(`https://records/clubs?q=${encodeURIComponent((url.searchParams.get('q') ?? '').slice(0, 24))}${url.searchParams.get('sort') === 'wins' ? '&sort=wins' : ''}`)
      if (req.method === 'GET' && parts.length === 3) {
        if (!CLUB_ID.test(id)) return Response.json({ error: 'no such club' }, { status: 404 })
        // a club's page is its whole record and a look through every live room: plenty for reading, not for hammering
        if (!(await allowed(env, req, 'clubview', 600))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        const res = await books.fetch(`https://records/clubs/${id}`)
        // who is in a room right now is not part of the page: only a member is told, with their own view of the club
        return res
      }
      // club matches: a challenge is sent, listed, answered or taken back, and an agreed one has a room
      const war = parts.length === 4 && ['challenge', 'challenges', 'war'].includes(parts[3]) ? parts[3] : parts.length === 5 && parts[3] === 'challenge' ? (parts[4] === 'answer' ? 'chanswer' : parts[4] === 'withdraw' ? 'chwithdraw' : '') : ''
      const op = parts.length === 2 ? 'create' : parts.length === 4 && CLUB_OPS.includes(parts[3]) ? parts[3] : war
      if (req.method !== 'POST' || !op) return none()
      if (op !== 'create' && !CLUB_ID.test(id)) return Response.json({ error: 'no such club' }, { status: 404 })
      // a club is a name on a public list: an address makes a few an hour. The rest is ordinary use, and gets plenty.
      // An open board asks again by itself all hour: counted apart, so that reading it never uses up the presses
      if (!(await (op === 'create' ? allowed(env, req, 'clubmake', 5) : allowed(env, req, op === 'board' ? 'clubboard' : 'club', 600)))) return Response.json({ error: 'too many, try later' }, { status: 429 })
      // a line on a board is read by up to thirty people: fewer of those an hour than of the rest
      if (op === 'post' && !(await allowed(env, req, 'clubpost', 120))) return Response.json({ error: 'too many, try later' }, { status: 429 })
      // a challenge lands in front of another club's officers: a few an hour is all anyone means
      if (op === 'challenge' && !(await allowed(env, req, 'clubwar', 30))) return Response.json({ error: 'too many, try later' }, { status: 429 })
      const body = (await bodyOf(req)) as Record<string, unknown> | null
      const who = await whoIs(env, body)
      if (!body || !who) return Response.json({ error: 'bad request' }, { status: 400 })
      // someone the operator has muted may not chat: nor write on a board. If the accounts cannot be asked, the line goes up
      if (op === 'post' && ((await accounts(env).mutedUntil(who).catch(() => 0)) > Date.now())) return Response.json({ error: 'muted' }, { status: 403 })
      // only the fields a club action reads go on; the books check each of them
      const ask = (more: object = {}) => books.fetch(`https://records/club/${op}?who=${who}&club=${id}`, { method: 'POST', body: JSON.stringify({ name: body.name, as: body.as, tag: body.tag, colour: body.colour, join: body.join, target: body.target, accept: body.accept, role: body.role, text: body.text, post: body.post, to: body.to, size: body.size, at: body.at, challenge: body.challenge, ...more }) })
      if (op === 'mine') {
        const seen = await ask()
        if (!seen.ok) return seen
        // the books know the members; only the directory knows which of them are in a room right now. A member is told, nobody else
        const ids = await books.fetch(`https://records/clubs/${id}`).then(async r => ((await r.json()) as { club: { members: { id: string }[] } }).club.members.map(m => m.id)).catch((): string[] => [])
        const online = !ids.length ? [] : await env.DIRECTORY.get(env.DIRECTORY.idFromName('main')).fetch(`https://dir/in?ids=${ids.join(',')}`).then(async r => ((await r.json()) as { ids: string[] }).ids).catch((): string[] => [])
        return Response.json({ ...((await seen.json()) as object), online })
      }
      if (op !== 'room' && op !== 'war') return ask()
      // the club's own private room, or the one room of an agreed club match: the books keep its code, and only from here can it be seen whether that room still stands
      const kept = await ask()
      if (!kept.ok) return kept
      const { code: was, war: match } = (await kept.json()) as { code: string; war?: unknown }
      if (CODE.test(was) && ((await room(env, was).fetch('https://room/exists').then(r => r.json()).catch(() => null)) as { exists?: boolean } | null)?.exists) return Response.json({ code: was })
      if (!(await roomsOpen(env))) return shut()
      // a new club room is a new room like any other, and counts against the same hourly number
      if (!(await allowed(env, req, 'room', 90))) return Response.json({ error: 'too many, try later' }, { status: 429 })
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomCode()
        // two members asking at once both make a room; the books keep the first and both are told that one
        if (op === 'room' && (await room(env, code).fetch(`https://room/create?code=${code}`)).ok) return ask({ set: code, was })
        // the room of a club match is told which match it is; the caller is told its code and nothing more
        if (op === 'war' && (await room(env, code).fetch(`https://room/create?code=${code}`, { method: 'POST', body: JSON.stringify({ clubMatch: match }) })).ok) {
          const set = await ask({ set: code, was })
          return set.ok ? Response.json({ code: ((await set.json()) as { code: string }).code }) : set
        }
      }
      return Response.json({ error: 'could not create a room' }, { status: 503 })
    }
    if (parts[0] === 'api' && parts[1] === 'rooms') {
      if (req.method === 'POST' && parts.length === 2) {
        // every room is storage and a timer until it empties: an address gets a generous number an hour, not an endless one
        if (!(await allowed(env, req, 'room', 90))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        if (!(await roomsOpen(env))) return shut()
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
        const who = await whoIs(env, (await bodyOf(req)) as { token?: unknown; session?: unknown } | null)
        if (!who) return Response.json({ error: 'bad request' }, { status: 400 })
        if (!CODE.test(code)) return Response.json({ error: 'no such room' }, { status: 404 })
        if (!(await allowed(env, req, 'matchreplay', 20))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        return room(env, code).fetch(`https://room/keepmatch?who=${who}`, { method: 'POST' })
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
        const body = (await bodyOf(req)) as { token?: unknown; session?: unknown; data?: unknown; name?: unknown } | null
        const owner = await whoIs(env, body)
        if (!body || !owner) return Response.json({ error: 'bad request' }, { status: 400 })
        if (typeof body.data !== 'string' || body.data.length !== MAP_CHARS) return Response.json({ error: 'that is not a map' }, { status: 400 })
        if (!(await allowed(env, req, 'map', 10))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        const code = randomReplayCode()
        // a name lists the map for everyone to browse; one the name filter dislikes is shared by code only
        const raw = typeof body.name === 'string' ? body.name.slice(0, 80) : '', named = mapName(raw)
        // judged as typed, before the punctuation is taken out, so a link cannot slip through as plain words
        const listed = named && publicName(raw) === raw && publicName(named) === named ? named : null
        const res = await store.fetch(`https://replays/putmap?code=${code}&owner=${owner}${listed ? `&name=${encodeURIComponent(listed)}` : ''}`, { method: 'POST', body: body.data })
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

    // how the game is being run just now: the operator's notice, and whether guests may play
    // a browser says the game broke on it: a few dozen an hour from one address, small, and stored without anything about who
    if (parts[0] === 'api' && parts[1] === 'oops' && parts.length === 2 && req.method === 'POST') {
      if (!(await allowed(env, req, 'oops', 30))) return Response.json({ error: 'too many, try later' }, { status: 429 })
      const body = await bodyOf(req, 6000).catch(() => null)
      if (!body) return Response.json({ error: 'bad request' }, { status: 400 })
      const res = await env.RECORDS.get(env.RECORDS.idFromName('main')).fetch('https://records/oops', { method: 'POST', body: JSON.stringify(body) })
      return res.ok ? json({ ok: true }) : Response.json({ error: 'bad request' }, { status: 400 })
    }
    if (parts[0] === 'api' && parts[1] === 'status' && req.method === 'GET') return json(await accounts(env).status())

    // accounts: made by an admin only, so there is logging in and out here and no signing up
    if (parts[0] === 'api' && parts[1] === 'account' && parts.length === 3) {
      const book = accounts(env), session = bearer(req)
      if (req.method === 'POST' && parts[2] === 'login') {
        // every guess is a slow hash on the server: an address gets enough for a person who forgot, not for a list of passwords
        if (!(await allowed(env, req, 'login', 40))) return json({ error: 'too many, try later' }, 429)
        const body = (await bodyOf(req)) as { username?: unknown; password?: unknown } | null
        const got = await book.login(body?.username, body?.password, netKey(req.headers.get('cf-connecting-ip') ?? 'local'))
        return json(got, got.ok ? 200 : got.why === 'wrong' ? 401 : 403)
      }
      if (req.method === 'POST' && parts[2] === 'logout') { await book.logout(session); return json({ ok: true }) }
      if (req.method === 'GET' && parts[2] === 'me') { const me = await book.me(session); return me ? json(me) : json({ error: 'not logged in' }, 401) }
      if (req.method === 'POST' && parts[2] === 'data') {
        const body = (await bodyOf(req, 400_000)) as { data?: unknown } | null
        const got = await book.saveProgress(session, body?.data)
        return json(got, got.ok ? 200 : got.why === 'session' ? 401 : 413)
      }
      if (req.method === 'POST' && parts[2] === 'password') {
        if (!(await allowed(env, req, 'login', 40))) return json({ error: 'too many, try later' }, 429)
        const body = (await bodyOf(req)) as { old?: unknown; next?: unknown } | null
        const got = await book.changePassword(session, body?.old, body?.next)
        return json(got, got.ok ? 200 : got.why === 'session' ? 401 : 400)
      }
      return json({ error: 'not found' }, 404)
    }

    if (parts[0] === 'api' && parts[1] === 'admin') return admin(req, env, url, parts)

    // the one asking, as the record books know them: level, experience and the people they have played with
    if (parts[0] === 'api' && parts[1] === 'me' && parts.length === 2 && req.method === 'POST') {
      const id = await whoIs(env, (await bodyOf(req)) as { token?: unknown; session?: unknown } | null)
      if (!id) return Response.json({ error: 'bad request' }, { status: 400 })
      const books = env.RECORDS.get(env.RECORDS.idFromName('main'))
      // own=1: the links to replays they kept are for the player themselves, never on the page anyone can ask for
      const [profile, met] = await Promise.all([books.fetch(`https://records/profile?id=${id}&own=1`), books.fetch(`https://records/met?id=${id}`)])
      // someone who has not finished a match yet has no page in the books: they stand at the start
      const me = profile.ok ? ((await profile.json()) as Record<string, unknown>) : { id, name: '', rating: null, played: 0, won: 0, rank: null, matches: [], xp: 0, ...levelOf(0), missions: missionView(dayOf(Date.now()), []) }
      // their club comes with their page; someone with no page yet may still be in one
      const mine = profile.ok ? { club: me.club, clubInvites: me.clubInvites } : await books.fetch(`https://records/club/of?who=${id}`).then(async r => { const of = (await r.json()) as { club?: unknown; invites?: unknown }; return { club: of.club ?? undefined, clubInvites: of.invites } }).catch(() => ({}))
      return Response.json({ ...me, ...mine, met: ((await met.json()) as { rows: unknown[] }).rows })
    }

    // friends, for accounts: the lists of the one asking, and asking for or letting go of another account
    if (parts[0] === 'api' && parts[1] === 'friends' && parts.length === 2 && req.method === 'POST') {
      if (!(await allowed(env, req, 'friends', 240))) return Response.json({ error: 'too many, try later' }, { status: 429 })
      const body = (await bodyOf(req)) as { token?: unknown; session?: unknown; add?: unknown; remove?: unknown } | null
      const id = await whoIs(env, body)
      if (!id) return Response.json({ error: 'bad request' }, { status: 400 })
      const none = { account: false, friends: [], asked: [], asking: [], canAdd: [] }
      // a guest has no friends list, and is told nothing about anyone
      if (!(id in (await accounts(env).usernames([id])))) return Response.json(typeof body?.add === 'string' ? { error: 'login' } : none, { status: typeof body?.add === 'string' ? 400 : 200 })
      const books = env.RECORDS.get(env.RECORDS.idFromName('main'))
      const lists = async () => (await (await books.fetch(`https://records/friends?id=${id}`)).json()) as { mine: string[]; theirs: string[] }
      // the people this account has played with, from the record books: the only ones it may ask, and the names it already knows
      const met = ((await (await books.fetch(`https://records/met?id=${id}`)).json()) as { rows: { id: string; name: string }[] }).rows
      const played = new Map(met.map(m => [m.id, m.name]))
      const ID16 = /^[0-9a-f]{16}$/
      if (typeof body?.add === 'string') {
        const other = body.add, now = await lists()
        // names come from the account book and from nowhere else: an id it does not know is a guest
        const names = ID16.test(other) ? await accounts(env).usernames([id, other]) : { [id]: '' }
        const why = mayAdd(id, other, names, now.mine.length, played.has(other) || now.theirs.includes(other))
        if (why) return Response.json({ error: why }, { status: 400 })
        await books.fetch(`https://records/friends?id=${id}&other=${other}&op=add`, { method: 'POST' })
      } else if (typeof body?.remove === 'string' && ID16.test(body.remove)) await books.fetch(`https://records/friends?id=${id}&other=${body.remove}&op=remove`, { method: 'POST' })
      const got = await lists(), sorted = friendLists(got.mine, got.theirs)
      const names = await accounts(env).usernames([...new Set([...sorted.friends, ...sorted.asked, ...sorted.asking, ...played.keys()])].slice(0, 200))
      // a login name is shown only between friends; until then it is the name they played under. An account that is gone drops off.
      const named = (ids: string[], link: 'friends' | 'asked' | 'asking') => ids.filter(k => k in names).map(k => ({ id: k, name: shownName(link, names[k], played.get(k)) }))
      // a friend waiting in a room with a seat can be joined there; the list not answering only means nobody is shown as waiting
      const rooms = sorted.friends.length
        ? await env.DIRECTORY.get(env.DIRECTORY.idFromName('main')).fetch(`https://dir/where?ids=${sorted.friends.slice(0, 200).join(',')}`).then(async r => ((await r.json()) as { rooms: Record<string, string> }).rooms).catch((): Record<string, string> => ({}))
        : {}
      return Response.json({
        account: true, friends: named(sorted.friends, 'friends').map(f => (rooms[f.id] ? { ...f, room: rooms[f.id] } : f)), asked: named(sorted.asked, 'asked'), asking: named(sorted.asking, 'asking'),
        // who among the people played with can still be asked: worked out here from the record books, never from a list the browser sends
        canAdd: [...played.keys()].filter(k => k in names && k !== id && !got.mine.includes(k)),
      })
    }

    // tournaments: make one, sign up, start it (the host), or look at the draw
    if (parts[0] === 'api' && parts[1] === 'tournaments') {
      const body = req.method === 'POST' ? ((await bodyOf(req)) as { token?: unknown; session?: unknown; name?: unknown; title?: unknown } | null) : null
      // who is asking is proved by their session, or by the secret token their browser holds: sent in the body and never in an address
      const id = await whoIs(env, body)
      const cup = (code: string) => env.TOURNAMENT.get(env.TOURNAMENT.idFromName(code))
      const pass = (b: unknown) => ({ method: 'POST', body: JSON.stringify(b) })
      if (req.method === 'POST' && parts.length === 2) {
        if (!id) return Response.json({ error: 'bad request' }, { status: 400 })
        if (!(await allowed(env, req, 'cup', 6))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        if (!(await roomsOpen(env))) return shut()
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
    if (parts[0] === 'api' && ['leaderboard', 'daily', 'profile', 'ranks', 'forget'].includes(parts[1])) {
      const books = env.RECORDS.get(env.RECORDS.idFromName('main'))
      if (req.method === 'GET' && parts[1] === 'leaderboard' && parts.length === 2) return books.fetch(`https://records/board?span=${['week', 'season', 'marksman'].includes(url.searchParams.get('span') ?? '') ? url.searchParams.get('span') : 'all'}`)
      if (req.method === 'GET' && parts[1] === 'daily' && parts.length === 3 && /^(\d{4}-\d{2}-\d{2}|wk-\d{4,5})$/.test(parts[2])) return books.fetch(`https://records/daily?day=${parts[2]}`)
      if (req.method === 'GET' && parts[1] === 'profile' && parts.length === 3 && /^[0-9a-f]{16}$/.test(parts[2])) return books.fetch(`https://records/profile?id=${parts[2]}`)
      // the ranks of the players in a room, for the badge by each seat
      if (req.method === 'GET' && parts[1] === 'ranks' && parts.length === 2) {
        const ids = (url.searchParams.get('ids') ?? '').split(',').filter(id => /^[0-9a-f]{16}$/.test(id)).slice(0, 8)
        if (!ids.length) return Response.json({ ranks: {} })
        if (!(await allowed(env, req, 'ranks', 600))) return Response.json({ error: 'too many, try later' }, { status: 429 })
        return books.fetch(`https://records/ranks?ids=${ids.join(',')}`)
      }
      if (req.method === 'POST' && parts[1] === 'forget' && parts.length === 2) {
        // proof of who is asking is the secret token only that browser holds; the books know players by its hash
        const who = await whoIs(env, (await bodyOf(req)) as { token?: unknown; session?: unknown } | null)
        if (!who) return Response.json({ error: 'bad request' }, { status: 400 })
        return forget(env, who)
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
