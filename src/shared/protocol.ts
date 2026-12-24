import type { Action, Effect, MatchView } from './match'
import type { Mine } from './types'
import type { Refusal } from './account'

export type ClientMsg =
  /** must be the first message; `token` is the secret that lets this browser reclaim its seat */
  | { t: 'hello'; token: string; name: string; /** set by a logged-in player: who they are is then their account, not this browser */ session?: string }
  | { t: 'act'; action: Action }
  | { t: 'chat'; text: string; /** only to my own team */ team?: boolean }
  | { t: 'emote'; emote: EmoteId }
  /** a complaint about another player in this room, for the people who run the game */
  | { t: 'report'; target: string; reason: string }
  | { t: 'ping' }

export type ServerMsg =
  | { t: 'welcome'; you: string; view: MatchView }
  | { t: 'state'; view: MatchView }
  /** sent to one player: the mines their own side has laid */
  | { t: 'mines'; mines: Mine[] }
  /** `replay` comes with the shot that ends a round: the code its replay can be watched under */
  | { t: 'fx'; effect: Effect; replay?: string }
  | { t: 'chat'; from: string; name: string; text: string; team?: true }
  /** a player's emote, shown for a moment above their tank; never saved */
  | { t: 'emote'; from: string; emote: EmoteId }
  | { t: 'error'; why: string }
  /** the room will not have this socket, and trying again would not help */
  | { t: 'refused'; why: Refusal; /** for a ban: when it ends (absent for one that does not), and what the player was told */ until?: number; note?: string }
  | { t: 'pong' }

export const MAX_MSG_BYTES = 2048
export const MAX_MSGS_PER_SEC = 20
export const MAX_CHAT = 200

/** The emotes a player can show above their tank, and what each looks like. */
export const EMOTES = { cheer: '🎉', laugh: '😂', salute: '🫡', oops: '😅', wow: '😮', grr: '😤' } as const
export type EmoteId = keyof typeof EMOTES
export const isEmote = (v: unknown): v is EmoteId => typeof v === 'string' && Object.hasOwn(EMOTES, v)
/** a player may send one emote this often */
export const EMOTE_GAP_MS = 3000
