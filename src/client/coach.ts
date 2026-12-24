import { STEPS, further, resumeAt, stepDone, type Snap, type StepId } from '../shared/tutorial'

/**
 * Where the player is in the first-match walk-through. One place for it, because the walk-through crosses screens:
 * it starts on the gun controls, goes through the shop, and ends back on the gun.
 * The step is kept in this browser, so closing the tab takes it up again at the same step.
 */
const KEY = 'shellfall.tutorial', OLD = 'shellfall.coached'
const read = (k: string): string | null => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k: string, v: string): void => { try { localStorage.setItem(k, v) } catch { /* it lasts for this visit only */ } }

// someone who finished the old, shorter walk-through is not walked through again
let at: StepId | 'done' = read(OLD) && !read(KEY) ? 'done' : resumeAt(read(KEY))
let from: Snap | null = null

function go(to: StepId | 'done', now: Snap | null): void {
  at = to
  from = now
  write(KEY, to)
  if (to === 'done') write(OLD, '1')
}

// logging in brings the account's saved step into this browser: take it up if it is further along
if (typeof window !== 'undefined') window.addEventListener('shellfall:account', () => { const to = further(at, read(KEY)); if (to !== at) { at = to; from = null } })

export const coach = {
  /** the step being taught now, or null when the walk-through is over */
  step: (): StepId | null => (at === 'done' ? null : at),
  /** which step of how many, counting from one */
  count: (): { n: number; total: number } => ({ n: STEPS.findIndex(s => s.id === at) + 1, total: STEPS.length }),
  /** Shows the walk-through what the player has just done; it moves on when the step's task is done. True if it moved. */
  see(now: Snap): boolean {
    if (at === 'done') return false
    // each step is measured from the moment it began, so the move that finished one cannot be missed by the next
    from ??= now
    if (!stepDone(at, from, now)) return false
    coach.next(now)
    return true
  },
  /** on to the next step: the player said so, or did what was asked */
  next(now: Snap | null = null): void {
    const i = STEPS.findIndex(s => s.id === at)
    go(i < 0 || i + 1 >= STEPS.length ? 'done' : STEPS[i + 1].id, now)
  },
  skip: (): void => go('done', null),
  /** from the top again, for "How to play" */
  restart(): void {
    try { localStorage.removeItem(OLD) } catch { /* nothing kept, nothing to clear */ }
    go(STEPS[0].id, null)
  },
}
