import type { Action, Effect, MatchView } from './match'
import type { Mine } from './types'

export type ClientMsg =
  /** must be the first message; `token` is the secret that lets this browser reclaim its seat */
  | { t: 'hello'; token: string; name: string }
  | { t: 'act'; action: Action }
  | { t: 'chat'; text: string }
  | { t: 'ping' }

export type ServerMsg =
  | { t: 'welcome'; you: string; view: MatchView }
  | { t: 'state'; view: MatchView }
  /** sent to one player: the mines their own side has laid */
  | { t: 'mines'; mines: Mine[] }
  | { t: 'fx'; effect: Effect }
  | { t: 'chat'; from: string; name: string; text: string }
  | { t: 'error'; why: string }
  | { t: 'pong' }

export const MAX_MSG_BYTES = 2048
export const MAX_MSGS_PER_SEC = 20
export const MAX_CHAT = 200
