import { copyBox } from './ui/dialog'
import { CLEAR_SKIES } from '../shared/sky'
import { GRID } from '../shared/constants'
import type { MatchView } from '../shared/match'
import type { ServerMsg } from '../shared/protocol'
import { REPLAY_CODE, isMatchReplay, type MatchReplay, type ReplayData } from '../shared/replay'
import type { Player } from '../shared/types'
import { WEAPONS } from '../shared/weapons'
import { h } from './dom'
import { nm, t } from './i18n'
import type { Game } from './game'
import { startMatchReplay } from './matchReplay'
import { auth } from './net'
import { store } from './store'

/** The replay code in an address like /replay/ABCD2345, if that is what this page was opened on. */
export function replayCodeOf(pathname: string): string | null {
  const code = /^\/replay\/([A-Za-z0-9]{8})\/?$/.exec(pathname)?.[1].toUpperCase()
  return code && REPLAY_CODE.test(code) ? code : null
}

// ---------- in a room: the link to the last round's final shot ----------

let lastCode: string | null = null

/** Watches the room's messages for the code of the shot that ended the round; a new round or a new room forgets it. */
export function noteReplay(m: ServerMsg): void {
  // a kept match is this match's: a new one, or another room, starts without
  if (m.t === 'welcome' || (m.t === 'state' && m.view.phase !== 'over')) kept = null
  if (m.t === 'welcome' || (m.t === 'state' && m.view.terrain)) lastCode = null
  else if (m.t === 'fx' && m.effect.e === 'shot' && m.effect.final) lastCode = m.replay ?? null
}

/** Copies text, or fails: a browser that leaves the question of permission hanging must not leave the button waiting with it. */
function copy(text: string): Promise<void> {
  return Promise.race([navigator.clipboard.writeText(text), new Promise<void>((_, no) => setTimeout(() => no(new Error('no answer')), 1500))])
}

/** A button that copies the link to the last round's final shot, or nothing if there is no replay of it. */
export function replayLinkButton(): HTMLElement | null {
  const code = lastCode
  if (!code) return null
  const url = `${location.origin}/replay/${code}`
  const button = h('button', {
    type: 'button', class: 'replay-link',
    onclick: async () => {
      try {
        await copy(url)
        button.textContent = t('replay.copied')
      } catch {
        // no clipboard here (an old browser, or the page is not allowed): show the link to copy by hand
        copyBox(t('replay.prompt'), url)
      }
    },
  }, t('replay.copy'))
  return button
}

// ---------- in a room: keeping the whole match that has just ended ----------

/** the link to the finished match once it has been kept, so the results screen can be drawn again without asking twice */
let kept: { room: string; url: string; copied: boolean } | null = null

/** True for matches the server will keep whole: not one played for a public table or a cup, and not the one-player modes. */
export const matchCanBeKept = (c: MatchView['config']): boolean => !c.tournament && !c.daily && c.campaign == null && c.mode !== 'range'

/**
 * "Share the whole match": asks the server to keep the match that has just ended, then shows the link to it and copies it.
 * The player's token goes in the body of the request, as everywhere else.
 */
export function matchShareButton(room: string): HTMLElement {
  const linkTo = (k: { url: string; copied: boolean }) => h('a', { class: 'match-link', href: k.url, target: '_blank', rel: 'noopener' }, t(k.copied ? 'match.copied' : 'match.link'))
  if (kept?.room === room) return linkTo(kept)
  const button = h('button', {
    type: 'button', class: 'replay-link',
    onclick: async () => {
      button.disabled = true
      button.textContent = t('match.saving')
      try {
        const res = await fetch(`/api/rooms/${room}/replay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(auth()) })
        if (res.status === 429) { button.textContent = t('match.slow'); return }
        const got = (await res.json()) as { code?: unknown }
        if (!res.ok || typeof got.code !== 'string' || !REPLAY_CODE.test(got.code)) throw new Error('not kept')
        const url = `${location.origin}/replay/${got.code}`
        let copied = false
        // no clipboard here (an old browser, or the page is not allowed): the link is shown either way
        try { await copy(url); copied = true } catch { /* shown, not copied */ }
        kept = { room, url, copied }
        button.replaceWith(linkTo(kept))
      } catch {
        button.disabled = false
        button.textContent = t('match.failed')
      }
    },
  }, t('match.share'))
  return button
}

// ---------- the replay page ----------

function looksRight(d: unknown): d is ReplayData {
  const r = d as Partial<ReplayData> | null
  return !!r && r.v === 1 && Array.isArray(r.terrain) && r.terrain.length === GRID * GRID && Array.isArray(r.tanks) && Array.isArray(r.players)
    && !!r.shot && Array.isArray(r.shot.events) && !!r.shot.aim && Object.hasOwn(WEAPONS, r.shot.aim.weapon)
}

/** The match as it stood just before the shot, in the shape the scene draws from. `run` makes each showing a new turn. */
function viewOf(d: ReplayData, run: number): MatchView {
  const players = d.players.map(p => ({ ...p, connected: true, money: 0, score: 0, kills: 0, ammo: {}, items: {} }) as unknown as Player)
  // the scene picks the sky from the first and last letters of the room code and the round; these two letters give the sky that was seen
  const code = 'A' + String.fromCharCode(68 + ((((d.sky - 133 - d.round) % CLEAR_SKIES) + CLEAR_SKIES) % CLEAR_SKIES))
  return {
    code, phase: 'playing', config: { rounds: d.rounds, turnSecs: 0, teams: d.teams, map: d.map, ...(d.serious ? { fun: false } : {}) }, hostId: '', players,
    tanks: structuredClone(d.tanks), wind: d.wind, round: d.round, order: players.map(p => p.id), turn: d.shot.shooter, turnEndsAt: run, now: Date.now(),
    fires: d.fires ?? [], fields: d.fields ?? [], charges: d.charges ?? [], structs: structuredClone(d.structs ?? []), weather: d.weather ?? 'clear', bolt: null, ready: [], lastSurvivor: null,
    crates: [], nextWind: null, water: d.water, mines: [], lastTeam: null, terrain: d.terrain,
  }
}

/** Fetches a kept replay and plays its shot in the scene: no room, nobody to be, nothing to press but the two buttons. */
export async function startReplay(game: Game, ui: HTMLElement, code: string): Promise<void> {
  document.body.dataset.phase = 'replay'
  const line = h('p', { role: 'status' }, t('replay.loading'))
  const again = h('button', { type: 'button', class: 'primary', disabled: true }, t('replay.again'))
  const bar = h('div', { class: 'replay-bar' }, line, h('div', { class: 'replay-buttons' }, again, h('a', { href: '/' }, t('replay.back'))))
  ui.append(bar)

  let data: ReplayData
  try {
    const res = await fetch(`/api/replay/${code}`)
    if (res.status === 404) { line.textContent = t('replay.gone'); return }
    const got: unknown = await res.json()
    // the same address serves a whole match: that is played by running the rules again
    if (res.ok && isMatchReplay(got)) return startMatchReplay(game, bar, line, again, got as MatchReplay)
    if (!res.ok || !looksRight(got)) throw new Error('bad replay')
    data = got
  } catch {
    line.textContent = t('replay.failed')
    return
  }

  const shooter = data.players.find(p => p.id === data.shot.shooter)
  line.textContent = t('replay.line', { name: shooter ? nm(shooter.name) : t('someone'), weapon: t(`weapon.${data.shot.aim.weapon}.name`) })
  document.title = `${line.textContent} | Shellfall`

  let run = 0
  async function play(): Promise<void> {
    const mine = ++run
    again.disabled = true
    // nobody is "you" here, so nothing can be aimed, driven or fired
    store.you = ''
    store.mines = []
    store.set(viewOf(data, mine))
    // a moment to take in the ground before the gun goes off
    await new Promise(done => setTimeout(done, 1400))
    if (mine !== run) return
    try { await game.handle({ e: 'shot', shooter: data.shot.shooter, aim: data.shot.aim, events: data.shot.events, duration: data.shot.duration, final: true, ...(data.shot.finish ? { finish: data.shot.finish } : {}) }) } catch (err) { console.error(err) }
    if (mine === run) again.disabled = false
  }
  again.addEventListener('click', () => void play())
  void play()
}
