import './style.css'
import type { ServerMsg } from '../shared/protocol'
import { audio } from './audio'
import { h } from './dom'
import { createGame } from './game'
import { createInput } from './input'
import { connect, type Link } from './net'
import { store } from './store'
import { createChat } from './ui/chat'
import { homeScreen } from './ui/home'
import { createHud } from './ui/hud'
import { lobbyScreen } from './ui/lobby'
import { overScreen } from './ui/scoreboard'
import { shopScreen } from './ui/shop'

const canvas = document.getElementById('stage') as HTMLCanvasElement
const ui = document.getElementById('ui')!
const game = createGame(canvas)
createInput(game)

let link: Link | null = null
let notice: string | null = null
let homeEl: HTMLElement | null = null
let lastPhase = ''

const screen = h('div', { class: 'screen' })
const hud = createHud(game, leave)
const chat = createChat()
const offline = h('p', { class: 'offline', hidden: true, role: 'status' }, 'Connection lost. Reconnecting…')
hud.el.hidden = true
chat.el.hidden = true
ui.append(screen, hud.el, hud.toasts, chat.el, offline)
game.toast = text => hud.toast(text)

const invitedCode = () => /^\/r\/([A-Za-z]{5})\/?$/.exec(location.pathname)?.[1].toUpperCase() ?? null

// Messages are handled strictly in order, and a shot is played to the end before the state that follows it is shown.
const queue: ServerMsg[] = []
let pumping = false
async function pump(): Promise<void> {
  if (pumping) return
  pumping = true
  while (queue.length) {
    const m = queue.shift()!
    try {
      if (m.t === 'welcome') { store.you = m.you; store.set(m.view); game.unlock(); wearSavedLook() }
      else if (m.t === 'state') store.set(m.view)
      else if (m.t === 'mines') { store.mines = m.mines; store.emit() }
      // if the state that follows this effect is already waiting, we are behind: do not replay, just catch up
      else if (m.t === 'fx') await game.handle(m.effect, document.hidden || queue.some(q => q.t === 'state'))
    } catch (err) { console.error(err) }
  }
  pumping = false
}

/** In a lobby, puts the player back in the colour and tank they used last time, if the colour is free. */
function wearSavedLook(): void {
  const v = store.view, me = store.me()
  if (!v || !me || v.phase !== 'lobby' || lookSent) return
  lookSent = true
  try {
    const look = JSON.parse(localStorage.getItem('shellfall.look') ?? 'null') as { color?: number; body?: number } | null
    if (!look) return
    const colorFree = typeof look.color === 'number' && !v.players.some(p => p.id !== me.id && p.color === look.color)
    if ((colorFree && look.color !== me.color) || look.body !== me.body) link?.act({ a: 'setup', ...(colorFree ? { color: look.color } : {}), body: look.body })
  } catch { /* a damaged note is ignored */ }
}
let lookSent = false

function onMessage(m: ServerMsg): void {
  if (m.t === 'chat') {
    chat.add(m.name, m.text, m.from === store.you)
    // during a match the chat box is usually shut, so the line is also shown for a moment
    if (m.from !== store.you && !hud.el.hidden) hud.toast(`${m.name}: ${m.text.slice(0, 60)}`)
  }
  else if (m.t === 'error') { hud.toast(m.why); game.unlock() }
  else if (m.t !== 'pong') {
    queue.push(m)
    // nothing animates in a hidden tab, so a shot still playing there would block everything behind it
    if (document.hidden) game.skip()
    void pump()
  }
}

function enter(code: string, name: string): void {
  link?.close()
  queue.length = 0
  lookSent = false
  link = connect(code, name, onMessage, status => {
    offline.hidden = status !== 'lost'
    if (status === 'gone') { notice = 'That room has closed.'; leave() }
  })
  game.setLink(link)
  chat.setLink(link)
  if (invitedCode() !== code) history.pushState(null, '', `/r/${code}`)
}

function leave(): void {
  link?.close()
  link = null
  game.setLink(null)
  chat.setLink(null)
  queue.length = 0
  offline.hidden = true
  if (location.pathname !== '/') history.pushState(null, '', '/')
  homeEl = null
  store.clear()
}

async function join(name: string, code: string): Promise<string | null> {
  try {
    const r = (await (await fetch(`/api/rooms/${code}`)).json()) as { exists: boolean }
    if (!r.exists) return `There is no room ${code}. Check the code, or create a new room.`
    enter(code, name)
    return null
  } catch {
    return 'Could not reach the server. Check your connection and try again.'
  }
}

async function create(name: string): Promise<string | null> {
  try {
    const r = (await (await fetch('/api/rooms', { method: 'POST' })).json()) as { code?: string }
    if (!r.code) return 'Could not create a room just now. Try again in a moment.'
    enter(r.code, name)
    return null
  } catch {
    return 'Could not reach the server. Check your connection and try again.'
  }
}

function render(): void {
  const v = store.view
  const inMatch = !!v && (v.phase === 'playing' || v.phase === 'resolving')
  hud.el.hidden = !inMatch
  chat.el.hidden = !v
  document.body.dataset.phase = v?.phase ?? 'home'
  if (!inMatch) document.title = 'Shellfall'
  if (v && v.phase !== lastPhase) {
    if (v.phase === 'over') {
      const top = Math.max(...v.players.map(p => p.score))
      const mine = store.me()
      if (mine && lastPhase) {
        // a running tally kept on this device, shown on the first screen
        const rec = JSON.parse(localStorage.getItem('shellfall.record') ?? '{"played":0,"won":0}') as { played: number; won: number }
        rec.played++
        if (mine.score >= top) rec.won++
        localStorage.setItem('shellfall.record', JSON.stringify(rec))
      }
      if (!mine || mine.score >= top) audio.win()
      else audio.lose()
    }
    if (v.phase === 'shop') audio.ready()
    lastPhase = v.phase
  }
  if (!v) {
    lastPhase = ''
    if (!link && !homeEl) {
      homeEl = homeScreen({ create, join }, invitedCode(), notice)
      notice = null
      screen.replaceChildren(homeEl)
    } else if (link && !homeEl) screen.replaceChildren(h('p', { class: 'joining' }, 'Joining the room…'))
    return
  }
  homeEl = null
  const mine = store.me()
  if (v.phase === 'lobby' && mine && lookSent) localStorage.setItem('shellfall.look', JSON.stringify({ color: mine.color, body: mine.body }))
  if (inMatch) { screen.replaceChildren(); hud.update(); return }
  if (!link) return
  // keep the keyboard where it was when a panel is redrawn
  const focus = document.activeElement instanceof HTMLElement ? [...screen.querySelectorAll('button,select,input')].indexOf(document.activeElement) : -1
  const scroll = screen.firstElementChild?.scrollTop ?? 0
  screen.replaceChildren(v.phase === 'lobby' ? lobbyScreen(link, leave) : v.phase === 'shop' ? shopScreen(link) : overScreen(link, leave))
  if (screen.firstElementChild) screen.firstElementChild.scrollTop = scroll
  if (focus >= 0) (screen.querySelectorAll('button,select,input')[focus] as HTMLElement | undefined)?.focus()
}

store.subscribe(render)
setInterval(() => {
  hud.tick()
  const c = screen.querySelector('[data-clock]')
  if (c) c.textContent = `${store.secondsLeft()} s`
}, 200)
document.addEventListener('visibilitychange', () => { if (document.hidden) game.skip() })
window.addEventListener('popstate', () => {
  const code = invitedCode()
  if (!code && link) leave()
  else if (code && !link) { homeEl = null; render() }
})

const invited = invitedCode(), savedName = localStorage.getItem('shellfall.name')
if (invited && savedName) {
  // coming back to a room you were in (a reload, or a second visit): go straight in
  render()
  void join(savedName, invited).then(problem => { if (problem) { notice = problem; leave() } })
  screen.replaceChildren(h('p', { class: 'joining' }, 'Joining the room…'))
} else render()
