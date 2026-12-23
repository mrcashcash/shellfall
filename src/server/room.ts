import { DurableObject } from 'cloudflare:workers'
import { createMatch } from '../shared/match'
import type { ServerMsg } from '../shared/protocol'
import { RoomCore, type Saved } from './core'
import type { Env } from './index'

const MAX_SOCKETS = 32
const KEY = 'room'

/** One private game room. All rules live in RoomCore; this class is storage, sockets and the alarm. */
export class Room extends DurableObject<Env> {
  private core: RoomCore | null = null
  private writes: Promise<unknown>[] = []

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
          if (code) this.writes.push(this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('main')).fetch('https://dir/set', { method: 'POST', body: JSON.stringify({ code, entry }) }).catch(() => undefined))
        },
        save: state => {
          if (state) this.writes.push(this.ctx.storage.put(KEY, state))
          else this.destroy()
        },
      },
      saved,
    )
    return this.core
  }

  private async flush(): Promise<void> {
    const w = this.writes
    this.writes = []
    await Promise.all(w)
  }

  private idOf(ws: WebSocket): string | null {
    return (ws.deserializeAttachment() as { id?: string } | null)?.id ?? null
  }

  private sendTo(id: string | null, msg: ServerMsg): void {
    const text = JSON.stringify(msg)
    for (const ws of this.ctx.getWebSockets()) {
      const who = this.idOf(ws)
      if (!who || (id !== null && who !== id)) continue
      try { ws.send(text) } catch { /* socket is closing */ }
    }
  }

  private destroy(): void {
    const code = this.core?.match.code
    if (code && this.core?.match.config.open) this.writes.push(this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('main')).fetch('https://dir/set', { method: 'POST', body: JSON.stringify({ code, entry: null }) }).catch(() => undefined))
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
      await this.ctx.storage.put(KEY, saved)
      const core = await this.load()
      core?.alarm(now) // arms the clean-up timer in case nobody ever joins
      await this.flush()
      return new Response('ok')
    }
    if (url.pathname === '/exists') return Response.json({ exists: !!(await this.ctx.storage.get(KEY)) })

    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('expected a websocket', { status: 426 })
    if (!(await this.load())) return new Response('no such room', { status: 404 })
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response('room is busy', { status: 503 })
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const core = await this.load()
    if (!core) return ws.close(1001, 'room closed')
    const now = Date.now()
    const id = this.idOf(ws)
    if (id) core.receive(id, raw, now)
    else {
      const hello = RoomCore.parseHello(raw)
      if (!hello) return ws.close(1008, 'say hello first')
      // players are known to each other by a hash, so the secret token never leaves this socket
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(hello.token))
      const hashed = [...new Uint8Array(digest)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('')
      ws.serializeAttachment({ id: hashed })
      core.hello(hashed, hello.name, now)
    }
    await this.flush()
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const id = this.idOf(ws)
    try { ws.close() } catch { /* already closed */ }
    const core = await this.load()
    if (!core || !id) return
    // another tab of the same player may still be open
    if (this.ctx.getWebSockets().some(o => o !== ws && this.idOf(o) === id)) return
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
