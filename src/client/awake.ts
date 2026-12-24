/**
 * Keeps a phone's screen from going dark while a match is on: most of a match is spent waiting for other people's turns,
 * and a screen that sleeps then drops the connection. A browser without the feature, or one that refuses, is left alone.
 */
type Lock = { release(): Promise<void> }
let want = false
let held: Lock | null = null

async function take(): Promise<void> {
  if (!want || held || typeof document === 'undefined' || document.hidden) return
  const nav = navigator as Navigator & { wakeLock?: { request(kind: 'screen'): Promise<Lock & EventTarget> } }
  try {
    const lock = await nav.wakeLock?.request('screen')
    if (!lock) return
    held = lock
    lock.addEventListener('release', () => { if (held === lock) held = null })
    // asked for while the match ended: give it straight back
    if (!want) void drop()
  } catch { /* refused (low battery, no permission): the match plays on */ }
}

async function drop(): Promise<void> {
  const lock = held
  held = null
  try { await lock?.release() } catch { /* already gone */ }
}

/** Says whether the screen should be kept on. Safe to call on every redraw. */
export function keepAwake(on: boolean): void {
  if (on === want) return
  want = on
  void (on ? take() : drop())
}

// the browser lets go of the screen when the tab is hidden: take it again when the player comes back
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { void take() })
