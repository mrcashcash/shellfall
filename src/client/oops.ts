import { oopsGate, tidyOops } from '../shared/oops'

/**
 * Tells the server when the game breaks in this browser. What is sent is described in `shared/oops.ts`: the fault and where
 * in the code it was, never who was playing. Sending is best effort and can never itself break anything.
 */
const may = oopsGate()
const build = (): string => {
  const src = (document.querySelector('script[type=module][src]') as HTMLScriptElement | null)?.src ?? ''
  return src.slice(src.lastIndexOf('/') + 1)
}

function report(msg: unknown, stack: unknown): void {
  try {
    const r = tidyOops({ msg: typeof msg === 'string' ? msg : String(msg), stack: typeof stack === 'string' ? stack : '', page: location.pathname, ua: navigator.userAgent, build: build() })
    if (!r || !may(r.key)) return
    void fetch('/api/oops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r), keepalive: true }).catch(() => undefined)
  } catch { /* a report that cannot be made is not made */ }
}

export function watchForCrashes(): void {
  window.addEventListener('error', e => {
    // a picture or script that failed to load arrives here too, with no error in it: that is the network, not a fault in the game
    if (!e.message) return
    report(e.message, (e.error as Error | undefined)?.stack)
  })
  window.addEventListener('unhandledrejection', e => {
    const why = e.reason as { message?: unknown; stack?: unknown } | undefined
    report(why?.message ?? String(e.reason), why?.stack)
  })
}
