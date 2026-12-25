import { CELL, GRID } from '../shared/constants'
import type { MatchView } from '../shared/match'
import type { Mine, Player, Tank, Terrain } from '../shared/types'

type Fn = () => void

/** The client's copy of the match. The server is the only writer of `view`; shot playback patches `terrain`. */
export const store = {
  view: null as MatchView | null,
  you: '',
  terrain: null as Terrain | null,
  /** bumped whenever a whole new terrain arrives */
  terrainRev: 0,
  /** mines laid by your own side; nobody else is told */
  mines: [] as Mine[],
  /** server clock minus local clock */
  skew: 0,
  /** a Spotting Round is in the air: what was left of the turn's clock (ms) when it went up. The clock stands there until the server says how the turn goes on */
  held: null as number | null,
  subs: new Set<Fn>(),

  subscribe(fn: Fn): Fn {
    this.subs.add(fn)
    return () => this.subs.delete(fn)
  },
  set(v: MatchView): void {
    if (v.terrain) {
      this.terrain = { n: GRID, cell: CELL, h: Float32Array.from(v.terrain) }
      this.terrainRev++
      this.mines = v.mines ?? []
    }
    if (v.phase !== 'playing' && v.phase !== 'resolving') this.mines = []
    this.skew = v.now - Date.now()
    this.held = v.held ?? null
    this.view = v
    this.emit()
  },
  emit(): void {
    for (const fn of [...this.subs]) fn()
  },
  clear(): void {
    this.view = null
    this.terrain = null
    this.emit()
  },
  me(): Player | undefined {
    return this.view?.players.find(p => p.id === this.you)
  },
  myTank(): Tank | undefined {
    return this.view?.tanks.find(t => t.id === this.you)
  },
  player(id: string): Player | undefined {
    return this.view?.players.find(p => p.id === id)
  },
  isHost(): boolean {
    return !!this.view && this.view.hostId === this.you
  },
  myTurn(): boolean {
    return !!this.view && this.view.phase === 'playing' && this.view.turn === this.you
  },
  /** A Spotting Round has gone up: the turn's clock stops where it is. The next word from the server starts it again. */
  hold(): void {
    if (this.view?.phase === 'playing' && this.view.turnEndsAt && this.held === null) this.held = Math.max(0, this.view.turnEndsAt - (Date.now() + this.skew))
  },
  /** seconds left on the current clock */
  secondsLeft(): number {
    if (!this.view || !this.view.turnEndsAt) return 0
    if (this.held !== null) return Math.ceil(this.held / 1000)
    return Math.max(0, Math.ceil((this.view.turnEndsAt - (Date.now() + this.skew)) / 1000))
  },
}
