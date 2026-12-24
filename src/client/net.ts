import type { Action } from '../shared/match'
import type { ClientMsg, ServerMsg } from '../shared/protocol'
import { account } from './account'

export type LinkStatus = 'connecting' | 'open' | 'lost' | 'gone'

export interface Link {
  /** false when the message could not be sent because the connection is down */
  send(m: ClientMsg): boolean
  act(a: Action): boolean
  close(): void
}

/** Who is asking, for a request's body: this browser's key, and the session of whoever is logged in. */
export const auth = (): { token: string; session?: string } => ({ token: token(), ...(account() ? { session: account()!.session } : {}) })

/** The id the server knows this player by: their account's, or for a guest a hash of the browser's secret token, as the server makes it. */
export async function myId(): Promise<string> {
  const a = account()
  if (a) return a.id
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token()))
  return [...new Uint8Array(digest)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('')
}

export function token(): string {
  let t = localStorage.getItem('shellfall.token')
  if (!t || t.length < 16) {
    t = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('')
    localStorage.setItem('shellfall.token', t)
  }
  return t
}

/** Opens the room socket and keeps it open, reconnecting with a growing delay if it drops. */
export function connect(code: string, name: string, on: (m: ServerMsg) => void, status: (s: LinkStatus) => void): Link {
  let ws: WebSocket | null = null
  let closed = false
  let delay = 500
  let ping = 0
  let everOpened = false

  const open = () => {
    status('connecting')
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const sock = new WebSocket(`${proto}://${location.host}/ws/${code}`)
    ws = sock
    sock.onopen = () => {
      everOpened = true
      delay = 500
      sock.send(JSON.stringify({ t: 'hello', ...auth(), name } satisfies ClientMsg))
      status('open')
      ping = window.setInterval(() => sock.readyState === 1 && sock.send('{"t":"ping"}'), 25000)
    }
    sock.onmessage = e => {
      if (closed) return
      try { on(JSON.parse(e.data as string) as ServerMsg) } catch (err) { console.error(err) }
    }
    sock.onclose = () => {
      clearInterval(ping)
      if (closed) return
      // a room that refuses the very first connection does not exist (any more)
      if (!everOpened) return status('gone')
      status('lost')
      setTimeout(() => {
        if (closed) return
        fetch(`/api/rooms/${code}`).then(r => r.json()).then((r: { exists: boolean }) => { if (!closed) r.exists ? open() : status('gone') }).catch(() => { if (!closed) open() })
      }, delay)
      delay = Math.min(8000, delay * 2)
    }
  }
  open()

  const send = (m: ClientMsg) => {
    if (ws?.readyState !== 1) return false
    ws.send(JSON.stringify(m))
    return true
  }
  return {
    send,
    act: a => send({ t: 'act', action: a }),
    close: () => { closed = true; clearInterval(ping); ws?.close() },
  }
}
