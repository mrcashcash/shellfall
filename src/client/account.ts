import { SYNC_KEYS, cleanProgress, isRole, type AccountView, type Progress, type Role, type Status } from '../shared/account'
import { mergeProgress, progressKey } from './sync'

/** Who is logged in on this device. The session is the secret; the rest is for show and is asked for again from the server. */
export interface Me { session: string; id: string; username: string; role: Role; bank: number; /** an admin gave out the password: the owner is asked to choose their own */ mustChange?: boolean }

const KEY = 'shellfall.session'
/** what this device held as a guest, put aside while an account is logged in and put back when it logs out */
const GUEST = 'shellfall.guest'
/** fired on `window` when the account, or what is known of it, changes */
export const ACCOUNT_EVENT = 'shellfall:account'

let me: Me | null | undefined
let pushed = ''

/** The account logged in on this device, or null for a guest. */
export function account(): Me | null {
  if (me !== undefined) return me
  me = null
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Me> | null
    if (raw && typeof raw.session === 'string' && raw.session.length === 64 && typeof raw.id === 'string' && typeof raw.username === 'string') me = { session: raw.session, id: raw.id, username: raw.username, role: isRole(raw.role) ? raw.role : 'user', bank: typeof raw.bank === 'number' ? raw.bank : 0, ...(raw.mustChange ? { mustChange: true } : {}) }
  } catch { /* a damaged note is a guest */ }
  return me
}

function remember(next: Me | null): void {
  me = next
  try { next ? localStorage.setItem(KEY, JSON.stringify(next)) : localStorage.removeItem(KEY) } catch { /* then it lasts for this visit */ }
  window.dispatchEvent(new Event(ACCOUNT_EVENT))
}

function read(): Progress {
  const out: Progress = {}
  for (const key of SYNC_KEYS) { const v = localStorage.getItem(`shellfall.${key}`); if (v !== null) out[key] = v }
  return out
}

function write(p: Progress): void {
  for (const key of SYNC_KEYS) {
    if (p[key] === undefined) localStorage.removeItem(`shellfall.${key}`)
    else localStorage.setItem(`shellfall.${key}`, p[key]!)
  }
}

const headers = (session: string) => ({ 'content-type': 'application/json', authorization: `Bearer ${session}` })

export type LoginProblem = 'wrong' | 'locked' | 'disabled' | 'busy' | 'unreachable'

/**
 * Logs in. The device's guest progress is put aside and the account's takes its place; the first time an account is
 * used, what the guest had earned here is joined into it. The page should be loaded again afterwards so every screen shows it.
 */
export async function login(username: string, password: string): Promise<LoginProblem | null> {
  let res: Response
  try { res = await fetch('/api/account/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) }) } catch { return 'unreachable' }
  if (res.status === 429) return 'busy'
  const got = (await res.json().catch(() => null)) as { ok?: boolean; why?: LoginProblem; session?: string; account?: AccountView; data?: unknown; fresh?: boolean } | null
  if (!got) return 'unreachable'
  if (!got.ok || !got.session || !got.account) return got.why ?? 'wrong'
  // logging in over another account: first back to the guest this device was, so that account's progress is not taken for the guest's
  if (account()) backToGuest()
  const mine = read(), theirs = cleanProgress(got.data) ?? {}
  const next = got.fresh ? mergeProgress(mine, theirs) : theirs
  next.name ??= got.account.username
  try {
    localStorage.setItem(GUEST, JSON.stringify(mine))
    write(next)
  } catch { /* storage is shut: the account still works for this visit */ }
  pushed = got.fresh ? '' : progressKey(next)
  remember({ session: got.session, id: got.account.id, username: got.account.username, role: got.account.role, bank: got.account.bank, ...(got.account.mustChange ? { mustChange: true } : {}) })
  if (got.fresh) await push()
  return null
}

/** Puts the device back as the guest it was before logging in. */
function backToGuest(): void {
  try {
    write(cleanProgress(JSON.parse(localStorage.getItem(GUEST) ?? '{}')) ?? {})
    localStorage.removeItem(GUEST)
  } catch { /* nothing to put back */ }
  pushed = ''
  remember(null)
}

/** Saves, logs out on the server, and puts the guest's progress back. The page should be loaded again afterwards. */
export async function logout(): Promise<void> {
  const a = account()
  if (!a) return
  await push()
  try { await fetch('/api/account/logout', { method: 'POST', headers: headers(a.session) }) } catch { /* the session then just runs out */ }
  backToGuest()
}

/** The server no longer knows this session (it ran out, the password changed, the account was switched off): this device is a guest again. */
export function dropSession(): void {
  if (account()) backToGuest()
}

/** Asks the server how the account stands: mostly for the bank. Null for a guest, and for a session that is no longer good. */
export async function refresh(): Promise<Me | null> {
  const a = account()
  if (!a) return null
  try {
    const res = await fetch('/api/account/me', { headers: headers(a.session) })
    if (res.status === 401) { dropSession(); return null }
    if (!res.ok) return a
    const got = (await res.json()) as AccountView
    if (account()?.session !== a.session) return account()
    if (got.bank !== a.bank || got.role !== a.role || got.username !== a.username || !!got.mustChange !== !!a.mustChange) remember({ session: a.session, id: a.id, bank: got.bank, role: got.role, username: got.username, ...(got.mustChange ? { mustChange: true } : {}) })
  } catch { /* offline: what is remembered will do */ }
  return account()
}

/** Saves the notes that belong to the player to their account, if any have changed since they were last saved. */
export async function push(leaving = false): Promise<void> {
  const a = account()
  if (!a) return
  let data = read(), key = progressKey(data)
  if (key === pushed) return
  const send = (d: Progress) => {
    const body = JSON.stringify({ data: d })
    // a request that has to outlive the page may only be small
    return fetch('/api/account/data', { method: 'POST', headers: headers(a.session), body, keepalive: leaving && body.length < 60_000 })
  }
  try {
    let res = await send(data)
    // too much to keep: the drawn maps are the bulk of it, and the rest matters more
    if (res.status === 413) { data = { ...data }; delete data.maps; res = await send(data) }
    if (res.status === 401) return dropSession()
    if (res.ok) pushed = key
  } catch { /* tried again at the next change */ }
}

export type PasswordProblem = 'wrong' | 'short' | 'same' | 'busy' | 'unreachable'
export async function changePassword(old: string, next: string): Promise<PasswordProblem | null> {
  const a = account()
  if (!a) return 'unreachable'
  try {
    const res = await fetch('/api/account/password', { method: 'POST', headers: headers(a.session), body: JSON.stringify({ old, next }) })
    if (res.ok) { void refresh(); return null }
    if (res.status === 429) return 'busy'
    if (res.status === 401) { dropSession(); return 'unreachable' }
    return ((await res.json().catch(() => null)) as { why?: PasswordProblem } | null)?.why ?? 'wrong'
  } catch { return 'unreachable' }
}

/** How the game is being run just now. Open to everyone when the server cannot be asked. */
export async function status(): Promise<Status> {
  try { return (await (await fetch('/api/status')).json()) as Status } catch { return { notice: '', guests: true, rooms: true } }
}

/** While an account is logged in, its notes are saved a few seconds after they change, and as the page is left. */
export function startSync(): void {
  setInterval(() => { if (!document.hidden) void push() }, 5000)
  document.addEventListener('visibilitychange', () => { if (document.hidden) void push(true) })
  window.addEventListener('pagehide', () => void push(true))
}
