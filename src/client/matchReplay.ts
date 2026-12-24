import { apply, publicView, type Match } from '../shared/match'
import { runMatchReplay, type MatchReplay } from '../shared/replay'
import { css, h } from './dom'
import { nm, t } from './i18n'
import type { Game } from './game'
import { store } from './store'

const SPEEDS = [1, 2, 4]
/** the longest this page waits where the players took their time: thinking over a shot, and shopping */
const THINK_MS = 2500, SHOP_MS = 1500, SWING_MS = 700

/**
 * Plays a whole kept match: the rules are run again here, step by step, and the scene is fed the same states and shot
 * effects a player in the room was sent. Nobody is "you", so nothing can be aimed, driven or fired.
 */
export function startMatchReplay(game: Game, bar: HTMLElement, line: HTMLElement, again: HTMLButtonElement, data: MatchReplay): void {
  // run it all once before showing any of it: a replay made under other rules, or one that does not come out as it was
  // played, is refused here and never shown wrongly
  const whole = runMatchReplay(data)
  if (!whole.ok) {
    line.textContent = t(whole.why === 'version' ? 'match.old' : 'match.broken')
    again.hidden = true
    return
  }
  const rounds = whole.rounds, steps = data.steps
  document.title = `${t('match.title')} | Shellfall`

  /** bumped whenever playing starts somewhere new, so the run before it stops at its next step */
  let run = 0, paused = false, speed = 1
  const rate = () => game.setRate(paused ? 0 : speed)

  /** Waits this long in match time: faster at speed, and not at all while paused. Ends early when playing has moved elsewhere. */
  const wait = (ms: number, mine: number) => new Promise<void>(done => {
    let left = ms, last = performance.now()
    const tick = () => {
      const now = performance.now()
      if (!paused) left -= (now - last) * speed
      last = now
      if (mine !== run || left <= 0) done()
      else setTimeout(tick, 40)
    }
    tick()
  })

  const scores = h('ul', { class: 'match-scores' })
  const pause = h('button', { type: 'button', onclick: () => { paused = !paused; pause.textContent = t(paused ? 'match.play' : 'match.pause'); pause.setAttribute('aria-pressed', String(paused)); rate() } }, t('match.pause'))
  const speeds = SPEEDS.map(n => h('button', { type: 'button', 'aria-pressed': String(n === 1), onclick: () => { speed = n; speeds.forEach((b, i) => b.setAttribute('aria-pressed', String(SPEEDS[i] === n))); rate() } }, `${n}×`))
  const jump = h('select', { 'aria-label': t('match.jump'), onchange: () => void play(Number(jump.value)) },
    rounds.map((_, i) => h('option', { value: String(i) }, t('match.round', { n: i + 1, of: data.setup.config.rounds }))))
  again.textContent = t('match.restart')
  again.disabled = false
  again.addEventListener('click', () => void play(0))
  bar.classList.add('match')
  line.after(scores, h('div', { class: 'match-controls' }, pause, h('span', { class: 'match-speeds', role: 'group', 'aria-label': t('match.speed') }, speeds), jump))

  /** Hands the scene the match as it stands, as a copy: the scene changes what it is given while a shot plays, and must never reach the rules' own match. */
  function show(m: Match, terrain: boolean): void {
    store.set(structuredClone(publicView(m, Date.now(), terrain)))
    tell(m)
  }

  function tell(m: Match): void {
    const turn = m.phase === 'playing' || m.phase === 'resolving' ? m.players.find(p => p.id === m.order[m.turn]) : null
    const round = t('match.round', { n: Math.min(m.round + 1, m.config.rounds), of: m.config.rounds })
    const top = [...m.players].sort((a, b) => b.score - a.score)
    line.textContent = m.phase === 'over'
      ? (m.config.teams || (top.length > 1 && top[0].score === top[1].score) ? t('match.over') : t('over.win', { name: nm(top[0].name) }))
      : `${round} · ${m.phase === 'shop' ? t('match.shop') : turn ? t('match.turn', { name: nm(turn.name) }) : ''}`
    scores.replaceChildren(...m.players.map(p => h('li', null, h('span', { class: 'dot', style: `background:${css(p.color)}` }), h('bdi', null, nm(p.name)), ' ', h('strong', null, String(p.score)))))
    const at = Math.min(m.round, rounds.length - 1)
    if (m.phase !== 'shop' && m.phase !== 'over' && jump.value !== String(at)) jump.value = String(at)
  }

  /** Plays from the start of a round to the end of the match. */
  async function play(round: number): Promise<void> {
    const mine = ++run
    // whatever shot was on the screen is over
    game.skip()
    const from = rounds[Math.max(0, Math.min(rounds.length - 1, round))] + 1
    const start = runMatchReplay(data, from)
    if (!start.ok) return
    const m = start.match
    store.you = ''
    store.mines = []
    rate()
    show(m, true)
    // a moment to take in the ground before anything happens
    await wait(1400, mine)
    for (let i = from; i < steps.length && mine === run; i++) {
      const [by, action, at] = steps[i]
      // the shot has been watched to its end already; otherwise wait as the players did, within reason
      const gap = m.phase === 'resolving' ? 0 : Math.min(at - steps[i - 1][2], m.phase === 'shop' ? SHOP_MS : THINK_MS)
      if (action.a === 'fire') {
        // the gun swings onto its target a moment before it fires, as it did in the room
        await wait(Math.max(0, gap - SWING_MS), mine)
        if (mine !== run) return
        try { await game.handle({ e: 'aim', id: by, aim: action.aim }) } catch (err) { console.error(err) }
        await wait(Math.min(gap, SWING_MS), mine)
      } else await wait(gap, mine)
      if (mine !== run) return
      const fx = apply(m, by, action, data.at + at)
      for (const e of fx) {
        if (mine !== run) return
        if (e.e === 'reject') { line.textContent = t('match.broken'); return }
        if (e.e === 'state') show(m, !!e.terrain)
        // nothing animates in a hidden tab, so there a shot is applied without being shown
        else try { await game.handle(structuredClone(e), document.hidden) } catch (err) { console.error(err) }
      }
      if (mine === run) tell(m)
    }
  }

  void play(0)
}
