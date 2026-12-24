/** How long after a line the next one from the same person still sits under the same name. */
export const CHAT_JOIN_MS = 90_000

/** What a key does to the chat: T opens it when nobody is typing, Escape shuts it. Everything else is left alone. */
export function chatKey(key: string, s: { open: boolean; typing: boolean }): 'open' | 'close' | null {
  if (key === 'Escape') return s.open ? 'close' : null
  if (key.toLowerCase() === 't' && !s.open && !s.typing) return 'open'
  return null
}

export interface ChatMark { from: string; at: number; team?: boolean }

/** Whether a line carries on from the one before it: same person, same audience, soon after. */
export function sameSpeaker(prev: ChatMark | null, next: ChatMark): boolean {
  return !!prev && prev.from === next.from && !!prev.team === !!next.team && next.at - prev.at < CHAT_JOIN_MS
}
