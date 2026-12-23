import { Directory } from './directory'
import { Room } from './room'

export { Directory, Room }

export interface Env {
  ROOM: DurableObjectNamespace<Room>
  DIRECTORY: DurableObjectNamespace<Directory>
  ASSETS: Fetcher
}

// no I or O, so a code read aloud is never ambiguous
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const CODE = /^[A-HJ-NP-Z]{5}$/

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5))
  return [...bytes].map(b => LETTERS[b % LETTERS.length]).join('')
}

const room = (env: Env, code: string) => env.ROOM.get(env.ROOM.idFromName(code))

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const parts = url.pathname.split('/').filter(Boolean)

    if (parts[0] === 'api' && parts[1] === 'rooms') {
      if (req.method === 'POST' && parts.length === 2) {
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
      return new Response('not found', { status: 404 })
    }

    if (parts[0] === 'ws' && parts.length === 2) {
      const code = parts[1].toUpperCase()
      if (!CODE.test(code)) return new Response('no such room', { status: 404 })
      return room(env, code).fetch(req)
    }

    return env.ASSETS.fetch(req)
  },
} satisfies ExportedHandler<Env>
