import type { Balance } from './balance'

/** What the client, the Worker and the account book all have to agree on. */

/** A username: 3 to 20 letters, digits, dots, dashes or underscores. Upper and lower case are the same name. */
export const USERNAME = /^[A-Za-z0-9][A-Za-z0-9._-]{2,19}$/
export const PASSWORD_MIN = 6
/** an admin's or a moderator's password opens the panel, so it has to be longer */
export const ADMIN_PASSWORD_MIN = 10
export const PASSWORD_MAX = 128
/** the most money an account can hold */
export const MAX_BANK = 9_999_999
/** a session lasts this long from the login that made it */
export const SESSION_MS = 30 * 86_400_000

/** A moderator keeps order (bans, rooms, reports) and sees everything; only an admin touches accounts, money and settings. */
export type Role = 'user' | 'mod' | 'admin'
export const isRole = (r: unknown): r is Role => r === 'user' || r === 'mod' || r === 'admin'

/** What an account's owner, and an admin, may see of it. Never the password or anything made from it. */
export interface AccountView { id: string; username: string; role: Role; bank: number; disabled: boolean; created: number; lastLogin: number; /** when its progress was last saved, 0 for never */ savedAt: number; /** the password was given out by an admin: the owner is asked to choose their own */ mustChange?: boolean }

/**
 * The notes a browser keeps under `shellfall.<key>` that belong to the player and not to the device:
 * these are saved to an account and put back wherever its owner logs in. Sound, graphics and language stay with the device.
 */
export const SYNC_KEYS = ['name', 'campaign', 'medals', 'record', 'daily', 'weekly', 'look', 'coached', 'maps', 'tutorial'] as const
export type SyncKey = (typeof SYNC_KEYS)[number]
export type Progress = Partial<Record<SyncKey, string>>
/** all of an account's saved notes together may be no longer than this */
export const MAX_PROGRESS_CHARS = 300_000

/** Only the known notes, only as text, and only if together they fit. Null for anything else. */
export function cleanProgress(raw: unknown): Progress | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: Progress = {}
  let size = 0
  for (const key of SYNC_KEYS) {
    const v = (raw as Record<string, unknown>)[key]
    if (typeof v !== 'string') continue
    size += v.length
    out[key] = v
  }
  return size <= MAX_PROGRESS_CHARS ? out : null
}

/** What anyone may know about how the game is being run just now. */
export interface Status { /** a line from the operator for the first screen; empty for none */ notice: string; /** may people play without logging in */ guests: boolean; /** may new rooms be made */ rooms: boolean; /** maintenance is announced: the moment new rooms stop */ closingAt?: number }
export const DEFAULT_STATUS: Status = { notice: '', guests: true, rooms: true }

/** Everything the operator sets. `Status` is what of it holds at a given moment, for anyone to know. */
export interface Settings {
  notice: string; /** the notice shows only between these; 0 for no limit on that side */ noticeFrom: number; noticeUntil: number
  guests: boolean; rooms: boolean
  /** when maintenance begins: from then no new room is made, and rooms in use carry on; 0 for none */ closingAt: number
  /** the money a new room starts everyone on */ cash: number
  /** the most an account's bank can hold */ bankCap: number
  /** what the shop charges in a new room, as a percentage of the listed prices */ prices: number
  balance?: Balance
}
/** the least and the most the shop's prices can be set to, in percent */
export const PRICE_PCT = { min: 25, max: 400 }
export const DEFAULT_SETTINGS: Settings = { notice: '', noticeFrom: 0, noticeUntil: 0, guests: true, rooms: true, closingAt: 0, cash: 1500, bankCap: MAX_BANK, prices: 100 }
/** the starting money a room can have: the host's three choices */
export const CASH_CHOICES = [800, 1500, 4000]

/** Why a room turned a socket away for good: the client must not just try again. */
export type Refusal = 'banned' | 'login' | 'session' | 'removed'

/** One player's complaint about another, as a room hands it to the accounts. */
export interface ReportIn { room: string; by: string; byName: string; target: string; targetName: string; reason: string; /** the room's last lines of chat, oldest first */ chat: string[] }
