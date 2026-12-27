import { roomLevel } from '../shared/quick'
import { mayJoin, queueOf } from '../shared/queue'
import { mayConnect, netKey } from '../shared/limit'
import { DurableObject } from 'cloudflare:workers'
import { CASH_CHOICES, SYSTEM, apply, applyModeDefaults, createMatch } from '../shared/match'
import type { ServerMsg } from '../shared/protocol'
import { packReplay, randomReplayCode } from '../shared/replay'
import { warSide, type ClubWar } from '../shared/clubs'
import type { Admit } from './accountBook'
import { RoomCore, type Saved } from './core'
import type { Env } from './index'

const MAX_SOCKETS = 32
const MAX_SILENT = 6
const MAX_WATCHERS = 8
const MAX_TABS = 3
/** every socket the room holds, in any state; and how many of those one address may hold */
const HARD_SOCKETS = 64
const PER_ADDRESS = 16
interface Tag { net?: string; id?: string; gone?: boolean; /** until when this player may not chat */ muted?: number }
const KEY = 'room'
/** the ids an admin has put out of this room: they are not let back in */
const BARRED = 'barred'

/** One private game room. All rules live in RoomCore; this class is storage, sockets and the alarm. */
export class Room extends DurableObject<Env> {
  private core: RoomCore | null = null
  private writes: Promise<unknown>[] = []
  /** a whole match on its way to being stored */
  private keeping: Promise<string | null> | null = null
  /** the room's last word to the public list, so that the next one goes out after it */
  private listing: Promise<unknown> = Promise.resolve()

  /** Rebuilds the in-memory room after a cold start or hibernation. Returns null if the room does not exist. */
  private async load(): Promise<RoomCore | null> {
    if (this.core) return this.core
    const saved = await this.ctx.storage.get<Saved>(KEY)
    if (!saved) return null
    this.core = new RoomCore(
      {
        send: (id, msg) => this.sendTo(id, msg),
        broadcast: msg => this.sendTo(null, msg),
        setAlarm: at => { this.writes.push(at === null ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(at)) },
        list: entry => {
          const code = this.core?.match.code ?? entry?.code
          if (!code) return
          // the level of the people in it goes on the list too, so quick match can seat players near their own rank;
          // the books not answering only means the room is listed without one
          const ids = entry ? (this.core?.match.players ?? []).filter(p => !p.bot && p.connected).map(p => p.id).slice(0, 8) : []
          const level: Promise<number | undefined> = ids.length
            ? this.env.RECORDS.get(this.env.RECORDS.idFromName('main')).fetch(`https://records/ranks?ids=${ids.join(',')}`)
                .then(async r => roomLevel(ids, ((await r.json()) as { ranks: Record<string, { placed: boolean; points: number }> }).ranks)).catch(() => undefined)
            : Promise.resolve(undefined)
          // one after another: a listing that waited on the books must never land after the news that came later
          this.listing = this.listing.then(() => level).then(at => this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('main')).fetch('https://dir/set', { method: 'POST', body: JSON.stringify({ code, entry: entry && at !== undefined ? { ...entry, level: at } : entry }) })).catch(() => undefined)
          this.writes.push(this.listing)
        },
        save: state => {
          if (state) this.writes.push(this.ctx.storage.put(KEY, state))
          else this.destroy()
        },
        record: result => {
          const t = result.tournament
          if (t) this.writes.push(this.env.TOURNAMENT.get(this.env.TOURNAMENT.idFromName(t.code)).fetch('https://cup/result', { method: 'POST', body: JSON.stringify(t) }).catch(() => undefined))
          this.writes.push(this.env.RECORDS.get(this.env.RECORDS.idFromName('main')).fetch('https://records/match', { method: 'POST', body: JSON.stringify(result) }).catch(() => undefined))
        },
        keepReplay: data => {
          const text = packReplay(data)
          if (!text) return null
          const code = randomReplayCode()
          this.writes.push(this.env.REPLAYS.get(this.env.REPLAYS.idFromName('main')).fetch(`https://replays/put?code=${code}`, { method: 'POST', body: text }).catch(() => undefined))
          return code
        },
        bank: (changes, match, final) => { this.writes.push(this.accounts().pay(changes, match, final).catch(() => undefined)) },
        muted: id => Math.max(0, ...this.ctx.getWebSockets().map(w => this.tag(w)).filter(k => !k.gone && k.id === id).map(k => k.muted ?? 0)),
        report: r => { this.writes.push(this.accounts().report(r).catch(() => undefined)) },
        track: live => {
          const code = this.core?.match.code ?? live?.code
          if (code) this.writes.push(this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('main')).fetch('https://dir/track', { method: 'POST', body: JSON.stringify({ code, live }) }).catch(() => undefined))
        },
      },
      saved,
    )
    return this.core
  }

  private accounts() {
    return this.env.ACCOUNTS.get(this.env.ACCOUNTS.idFromName('main'))
  }

  /** Every socket this person has here is told why and closed. */
  private async putOut(id: string, why: 'banned' | 'session' | 'removed'): Promise<void> {
    const theirs = this.live().filter(w => this.idOf(w) === id)
    for (const ws of theirs) {
      try { ws.send(JSON.stringify({ t: 'refused', why } satisfies ServerMsg)) } catch { /* socket is closing */ }
      this.shut(ws, 1008, why)
    }
    const core = theirs.length ? await this.load() : null
    if (core) { core.close(id, Date.now()); await this.flush() }
  }

  private async flush(): Promise<void> {
    const w = this.writes
    this.writes = []
    await Promise.all(w)
  }

  /** Sockets that are open and have not been turned away. One being closed lingers until the other end answers, and must not count. */
  private live(): WebSocket[] {
    return this.ctx.getWebSockets().filter(w => w.readyState === WebSocket.OPEN && !this.tag(w).gone)
  }

  /** What a socket carries: the address it came from, who it said it is, and whether it was turned away. */
  private tag(ws: WebSocket): Tag {
    return (ws.deserializeAttachment() as Tag | null) ?? {}
  }

  /** Turns a socket away: it is marked first, so that from this moment it counts as nobody. It stays charged to its address until it is really gone. */
  private shut(ws: WebSocket, code: number, why: string): void {
    try { ws.serializeAttachment({ net: this.tag(ws).net, gone: true }) } catch { /* already closed */ }
    try { ws.close(code, why) } catch { /* already closed */ }
  }

  private idOf(ws: WebSocket): string | null {
    const tag = this.tag(ws)
    return tag.gone ? null : tag.id ?? null
  }

  private sendTo(id: string | null, msg: ServerMsg): void {
    const text = JSON.stringify(msg)
    for (const ws of this.live()) {
      const who = this.idOf(ws)
      if (!who || (id !== null && who !== id)) continue
      try { ws.send(text) } catch { /* socket is closing */ }
    }
  }

  private destroy(): void {
    const code = this.core?.match.code
    if (code) this.writes.push(this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('main')).fetch('https://dir/track', { method: 'POST', body: JSON.stringify({ code, live: null }) }).catch(() => undefined))
    if (code && this.core?.match.config.open) {
      // behind any listing still on its way, so the room does not come back onto the list after it has gone
      this.listing = this.listing.then(() => this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('main')).fetch('https://dir/set', { method: 'POST', body: JSON.stringify({ code, entry: null }) })).catch(() => undefined)
      this.writes.push(this.listing)
    }
    this.core = null
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.close(1001, 'room closed') } catch { /* already closed */ }
    }
    this.writes.push(this.ctx.storage.deleteAlarm(), this.ctx.storage.deleteAll())
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/create') {
      if (await this.ctx.storage.get(KEY)) return new Response('taken', { status: 409 })
      const now = Date.now()
      const seed = crypto.getRandomValues(new Uint32Array(1))[0]
      const saved: Saved = { match: createMatch(url.searchParams.get('code') ?? '', seed), emptySince: now }
      // a secret of its own: the map and the shots, which everyone sees, come from the seed and must not give it away
      saved.match.mineKey = [...crypto.getRandomValues(new Uint32Array(8))]
      // a tournament makes its rooms with the two players and the duel already written in
      const preset = req.method === 'POST' ? ((await req.json().catch(() => null)) as { allow?: string[]; tournament?: { code: string; round: number; slot: number }; clubMatch?: ClubWar } | null) : null
      if (preset?.allow && preset.tournament) apply(saved.match, SYSTEM, { a: 'seed', allow: preset.allow, tournament: preset.tournament }, now)
      // an ordinary room starts on the money the operator has set (the host can still change it) and with the shop at the operator's prices
      else {
        const set = await this.accounts().economy().catch(() => null)
        if (set && CASH_CHOICES.includes(set.cash)) saved.match.config.cash = set.cash
        if (set && set.prices !== 100) saved.match.config.prices = set.prices
        if (set?.balance) saved.match.config.balance = set.balance
      }
      // an open game: a table of one kind, that nobody hosts
      const queue = queueOf(url.searchParams.get('queue'))
      if (queue) apply(saved.match, SYSTEM, { a: 'queue', id: queue.id }, now)
      // the match of one club against another: the Worker says which, as the books told it
      if (preset?.clubMatch) apply(saved.match, SYSTEM, { a: 'war', war: preset.clubMatch }, now)
      if (!queue) applyModeDefaults(saved.match)
      // a quick-match room is on the public list from the start
      if (url.searchParams.get('open') === '1') saved.match.config.open = true
      await this.ctx.storage.put(KEY, saved)
      const core = await this.load()
      core?.alarm(now) // arms the clean-up timer in case nobody ever joins
      await this.flush()
      return new Response('ok')
    }
    // for a tournament deciding a no-show: has the match begun, and who is in the room
    if (url.pathname === '/who') {
      const core = await this.load()
      if (!core) return new Response('no such room', { status: 404 })
      return Response.json({ phase: core.match.phase, here: core.match.players.filter(p => p.connected && !p.bot).map(p => p.id) })
    }
    // the operator shuts a room: everyone in it is sent back to the first screen
    if (url.pathname === '/close' && req.method === 'POST') {
      if (!(await this.load())) return new Response('no such room', { status: 404 })
      this.destroy()
      await this.flush()
      return new Response('ok')
    }
    // someone has been banned, or their account shut: any socket of theirs here is closed at once
    if (url.pathname === '/kick' && req.method === 'POST') {
      const id = url.searchParams.get('id') ?? '', asked = url.searchParams.get('why'), why = asked === 'banned' || asked === 'removed' ? asked : 'session'
      // someone an admin took out of this one room stays out of it
      if (why === 'removed') {
        if (!(await this.ctx.storage.get(KEY))) return new Response('no such room', { status: 404 })
        const barred = (await this.ctx.storage.get<string[]>(BARRED)) ?? []
        if (!barred.includes(id)) await this.ctx.storage.put(BARRED, [...barred, id].slice(-64))
      }
      await this.putOut(id, why)
      return new Response('ok')
    }
    // someone has been muted, or the mute lifted: their sockets here are told, so it holds from this moment
    if (url.pathname === '/mute' && req.method === 'POST') {
      const id = url.searchParams.get('id') ?? '', until = Number(url.searchParams.get('until')) || 0
      for (const ws of this.live()) if (this.idOf(ws) === id) ws.serializeAttachment({ ...this.tag(ws), muted: until } satisfies Tag)
      return new Response('ok')
    }
    // who is in the room, for the operator's panel
    if (url.pathname === '/people') {
      const core = await this.load()
      if (!core) return new Response('no such room', { status: 404 })
      return Response.json({ people: core.match.players.filter(p => !p.bot).map(p => ({ id: p.id, name: p.name, here: p.connected, host: p.id === core.match.hostId })) })
    }
    // a line from the operator to everyone in the room
    if (url.pathname === '/say' && req.method === 'POST') {
      const core = await this.load()
      if (!core) return new Response('no such room', { status: 404 })
      core.say(await req.text())
      return new Response('ok')
    }
    if (url.pathname === '/exists') return Response.json({ exists: !!(await this.ctx.storage.get(KEY)) })
    // a player asks for the match that has just ended to be kept whole. `who` is their id as the room knows it, worked out by the Worker from their token
    if (url.pathname === '/keepmatch' && req.method === 'POST') {
      const core = await this.load()
      if (!core) return Response.json({ error: 'no such room' }, { status: 404 })
      const got = core.matchReplayText(url.searchParams.get('who') ?? '')
      if ('error' in got) return Response.json(got, { status: got.error === 'only for players in the match' ? 403 : 409 })
      if ('code' in got) return Response.json(got)
      // two players pressing at once share one keeping, and so one code
      this.keeping ??= (async () => {
        const code = randomReplayCode()
        const res = await this.env.REPLAYS.get(this.env.REPLAYS.idFromName('main')).fetch(`https://replays/putmatch?code=${code}`, { method: 'POST', body: got.text }).catch(() => null)
        if (!res?.ok) return null
        core.matchKept(code)
        // the books tie the replay to the match, so it can be watched again from a player's list of matches
        const who = url.searchParams.get('who') ?? ''
        if (core.resultAt !== null) this.writes.push(this.env.RECORDS.get(this.env.RECORDS.idFromName('main')).fetch(`https://records/kept?at=${core.resultAt}&code=${code}&who=${who}`, { method: 'POST' }).catch(() => undefined))
        await this.flush()
        return code
      })().finally(() => { this.keeping = null })
      const code = await this.keeping
      return code ? Response.json({ code }) : Response.json({ error: 'could not keep the match' }, { status: 503 })
    }

    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('expected a websocket', { status: 426 })
    if (!(await this.load())) return new Response('no such room', { status: 404 })
    // sockets that have not said who they are do not count against the room, and only a few may wait at once:
    // otherwise anyone could fill a room with silent connections and lock its players out
    const socks = this.live(), silent = socks.filter(w => !this.idOf(w))
    // every connection, in any state, is charged to the address it came from: one address that opens too many, says nothing,
    // or never answers a close uses up its own share and is refused, and the places of everyone else are untouched
    const net = netKey(req.headers.get('cf-connecting-ip') ?? 'local')
    if (!mayConnect(this.ctx.getWebSockets().map(w => this.tag(w).net ?? ''), net, PER_ADDRESS, HARD_SOCKETS)) return new Response('too many connections', { status: 429 })
    if (socks.length - silent.length >= MAX_SOCKETS) return new Response('room is busy', { status: 503 })
    for (const w of silent.slice(0, Math.max(0, silent.length - MAX_SILENT + 1))) this.shut(w, 1008, 'say hello first')
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1])
    pair[1].serializeAttachment({ net } satisfies Tag)
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const core = await this.load()
    if (!core) return ws.close(1001, 'room closed')
    const now = Date.now()
    // a socket that was turned away has nothing more to say
    if (this.tag(ws).gone) return
    const id = this.idOf(ws)
    if (id) {
      const sat = core.match.players.some(q => q.id === id)
      // A club match is about to start: the books say once more which club each player is in, since someone may have left
      // theirs after sitting down. Whoever is no longer of their side is put out; if the books do not answer, nothing starts
      const war = core.match.config.clubMatch, sides = war ? core.starting(id, raw, true) : null
      if (war && sides) {
        const ranks = await this.env.RECORDS.get(this.env.RECORDS.idFromName('main')).fetch(`https://records/ranks?ids=${sides.join(',')}`)
          .then(async r => ((await r.json()) as { ranks: Record<string, { club?: string } | undefined> }).ranks).catch(() => null)
        if (!ranks) { try { ws.send(JSON.stringify({ t: 'error', why: 'the clubs could not be asked, try again' } satisfies ServerMsg)) } catch { /* socket is closing */ } return }
        for (const p of sides) if (warSide(war, ranks[p]?.club) !== core.match.players.find(q => q.id === p)?.team) await this.putOut(p, 'removed')
      }
      // Before a match that banks are brought to, the accounts say what each player has free and set it aside: what was
      // heard when they joined may since have gone into another room. It is also the moment anyone banned meanwhile is put out.
      const people = core.starting(id, raw)
      if (people) {
        const code = core.match.code
        const got = await this.accounts().reserve(code, people).catch(() => null)
        for (const gone of got?.out ?? []) await this.putOut(gone, 'banned')
        core.banks(got?.bank ?? {}, now)
        core.receive(id, raw, now)
        // whoever was set aside for and is not in the match with it after all (the start was refused, they left, the host
        // switched banks off meanwhile) has their money free again
        const m = core.match, staked = (p: string) => m.phase !== 'lobby' && m.players.some(q => q.id === p && q.stake !== undefined)
        const idle = people.filter(p => !staked(p))
        if (got && idle.length) this.writes.push(this.accounts().release(code, idle).catch(() => undefined))
      } else core.receive(id, raw, now)
      // whoever gave up their seat has left: their sockets go too, so that they do not stay on as watchers past the limit
      if (sat && !core.match.players.some(q => q.id === id)) for (const w of this.live()) if (this.idOf(w) === id) this.shut(w, 1000, 'left')
    } else {
      const hello = RoomCore.parseHello(raw)
      if (!hello) return this.shut(ws, 1008, 'say hello first')
      // players are known to each other by a hash, so the secret token never leaves this socket
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(hello.token))
      const hashed = [...new Uint8Array(digest)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('')
      // working out the hash let other messages in: this socket may have been turned away, closed, or have said hello twice meanwhile
      // A logged-in player is their account, whatever key this browser holds; anyone else is the guest that key makes them.
      // The accounts also say who is banned, and whether guests may play at all. If they cannot be asked, a guest plays on as
      // before; a session is never taken on trust.
      const pass: Admit = await this.accounts().admit(hello.session ?? null, hashed).catch((): Admit => (hello.session === undefined ? { ok: true, id: hashed } : { ok: false, why: 'session' }))
      const tag = this.tag(ws)
      if (tag.gone || tag.id || ws.readyState !== WebSocket.OPEN) return
      const barred = pass.ok && ((await this.ctx.storage.get<string[]>(BARRED)) ?? []).includes(pass.id)
      // a club match seats people by their club: the books say which one this is in. If they do not answer, the visitor watches
      const club = pass.ok && core.match.config.clubMatch
        ? await this.env.RECORDS.get(this.env.RECORDS.idFromName('main')).fetch(`https://records/ranks?ids=${pass.id}`)
            .then(async r => ((await r.json()) as { ranks: Record<string, { club?: string } | undefined> }).ranks[pass.id]?.club).catch(() => undefined)
        : undefined
      // a beginners' table: here, where who is asking is proved, whoever has a rank past it gets no seat and only watches.
      // Someone already seated keeps the seat, and if the books do not answer the visitor sits
      const kind = queueOf(core.match.config.queue)
      const past = pass.ok && kind?.max !== undefined && core.match.phase === 'lobby' && !core.match.players.some(p => p.id === pass.id)
        ? await this.env.RECORDS.get(this.env.RECORDS.idFromName('main')).fetch(`https://records/ranks?ids=${pass.id}`)
            .then(async r => !mayJoin(kind, ((await r.json()) as { ranks: Record<string, { placed: boolean; points: number } | undefined> }).ranks[pass.id])).catch(() => false)
        : false
      if (this.tag(ws).gone || this.tag(ws).id || ws.readyState !== WebSocket.OPEN) return
      if (!pass.ok || barred) {
        const no: ServerMsg = pass.ok ? { t: 'refused', why: 'removed' } : { t: 'refused', why: pass.why, ...(pass.until ? { until: pass.until } : {}), ...(pass.note ? { note: pass.note } : {}) }
        try { ws.send(JSON.stringify(no)) } catch { /* socket is closing */ }
        return this.shut(ws, 1008, no.why)
      }
      const who = pass.id
      ws.serializeAttachment({ net: tag.net, id: who, ...(pass.muted ? { muted: pass.muted } : {}) } satisfies Tag)
      core.hello(who, hello.name, now, pass.bank, club, past)
      if (past) try { ws.send(JSON.stringify({ t: 'error', why: 'that table is for beginners' } satisfies ServerMsg)) } catch { /* socket is closing */ }
      // judged by what the join came to, not by a guess beforehand: whoever did not get a seat is watching,
      // and watchers are capped so they can never take the places the players need
      const seated = (p: string) => core.match.players.some(q => q.id === p)
      const mine = this.live().filter(w => w !== ws && this.idOf(w) === who)
      if (!seated(who)) {
        // counted in sockets: 8 players with 3 tabs each, plus these, is exactly what the room holds
        const watching = this.live().filter(w => { const k = this.idOf(w); return !!k && !seated(k) }).length
        if (watching > MAX_WATCHERS) { this.shut(ws, 1013, 'room is busy'); await this.flush(); return }
      }
      // an open game in sides makes them even by rank as it begins: the books say where this one stands, and if they
      // do not answer the player counts as a beginner
      else if (core.wantsRanks()) {
        const ranks = await this.env.RECORDS.get(this.env.RECORDS.idFromName('main')).fetch(`https://records/ranks?ids=${who}`)
          .then(async r => ((await r.json()) as { ranks: Record<string, { placed: boolean; points: number }> }).ranks).catch(() => null)
        if (ranks) core.rank(ranks, Date.now())
      }
      // one person, a few tabs at most: the oldest are closed, so no single player can use up the room's sockets
      for (const old of mine.slice(0, Math.max(0, mine.length - MAX_TABS + 1))) this.shut(old, 1008, 'opened elsewhere')
    }
    await this.flush()
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const id = this.idOf(ws)
    try { ws.close() } catch { /* already closed */ }
    const core = await this.load()
    if (!core || !id) return
    // another tab of the same player may still be open
    if (this.live().some(o => o !== ws && this.idOf(o) === id)) return
    core.close(id, Date.now())
    await this.flush()
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws)
  }

  async alarm(): Promise<void> {
    const core = await this.load()
    if (!core) return
    core.alarm(Date.now())
    await this.flush()
  }
}
