/** Waiting anywhere: a seat at an open game is kept while the player looks at their profile or the record books, and this small bar keeps it in sight. */
import { queueOf } from '../../shared/queue'
import { h } from '../dom'
import { td } from '../i18n'
import { store } from '../store'
import { clock, firstRing, openStage, type OpenStage } from './openGame'

/** the panels an open game's lobby offers while the player waits, each with the key of its name */
export const PANELS = { profile: 'home.profile.title', tables: 'home.tables', medals: 'home.medals.title', how: 'home.how.title' } as const
export type Panel = keyof typeof PANELS

export interface Wait {
  /** the kind of table, as its queue id */
  kind: string
  seated: number
  seats: number
  stage: OpenStage
  /** server time the stage runs to: the start of the game, or the end of the roll-call */
  at?: number
  /** how many have answered the roll-call */
  here?: number
}

interface Table {
  phase: string
  config: { queue?: string }
  players: readonly { id: string; connected: boolean; bot?: unknown }[]
  startsAt?: number
  check?: { until: number; here: string[] }
}

/** What the bar has to say to one player, or null when they hold no seat at an open game that has yet to begin. */
export function waitOf(v: Table | null, you: string): Wait | null {
  const q = v && v.phase === 'lobby' ? queueOf(v.config.queue) : undefined
  if (!v || !q || !v.players.some(p => p.id === you)) return null
  const stage = openStage(v, you)
  return {
    // a seat whose player has dropped for a moment is not counted, as the countdown does not count it
    kind: q.id, seated: v.players.filter(p => p.bot || p.connected).length, seats: q.seats, stage,
    ...(v.check ? { at: v.check.until, here: v.check.here.length } : v.startsAt !== undefined ? { at: v.startsAt } : {}),
  }
}

/** The bar itself. When the roll-call opens it is the "I'm here" button and nothing else. */
export function waitBar(w: Wait, act: { here(): void; back(): void; ring(): void }): HTMLElement {
  // the server's time, read on this device's clock
  const left = () => (w.at ?? 0) - (Date.now() + store.skew)
  const everySecond = (el: HTMLElement, draw: () => void): HTMLElement => {
    draw()
    const timer = window.setInterval(() => { if (el.isConnected) draw(); else clearInterval(timer) }, 1000)
    return el
  }
  if (w.stage === 'call') {
    // the same notice the table gives: the title says so, and a chime rings once
    document.title = td('title.starting')
    if (firstRing(w.at ?? 0)) act.ring()
    const btn: HTMLButtonElement = h('button', { type: 'button', class: 'primary big', onclick: act.here })
    return h('div', { class: 'wait-bar call' }, everySecond(btn, () => { btn.textContent = td('open.here', { secs: Math.max(0, Math.ceil(left() / 1000)) }) }))
  }
  const time = h('span', { class: 'when', role: 'timer' })
  return h('div', { class: 'wait-bar' },
    h('div', null,
      h('strong', null, td('wait.seated', { kind: td(`open.${w.kind}.name`), n: w.seated, seats: w.seats })),
      w.stage === 'count' ? everySecond(time, () => { time.textContent = td('open.starts', { time: clock(left()) }) }) : null,
      w.stage === 'answered' ? h('span', { class: 'when' }, td('open.answered', { n: w.here ?? 0, total: w.seated })) : null),
    h('button', { type: 'button', class: 'quiet', onclick: act.back }, td('wait.back')))
}
