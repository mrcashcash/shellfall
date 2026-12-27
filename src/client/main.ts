import { buzz } from './haptics'
import { justWon } from './ui/results'
import { privacyScreen } from './ui/privacy'
import { medalGrid, profileScreen } from './ui/profile'
import { keysHelp } from './ui/controls'
import { waitBar, waitOf, type Panel, type Wait } from './ui/waitBar'
import './ui/waitBar.css'
import { MEDALS, earned } from '../shared/achievements'
import { modeSetup } from '../shared/balance'
import { balanceOf, firstStop, type Action, type Mode } from '../shared/match'
import { levelActions, stars } from '../shared/campaign'
import { dailyActions, dayOf, isWeek, weekKey } from '../shared/daily'
import { editorScreen } from './ui/editor'
import { createCup, cupScreen, tablesScreen } from './ui/tables'
import { campaignStars, dailyBest, medalsWon } from './progress'
import './style.css'
import { keepAwake } from './awake'
import { watchForCrashes } from './oops'
import { EMOTES, type ServerMsg } from '../shared/protocol'
import { audio } from './audio'
import { h } from './dom'
import { botText, nm, serverText, t, td } from './i18n'
import { LOOKS, readCounters, unlocked } from './looks'
import { createGame } from './game'
import { loadAuthored } from './scene/authored'
import { createInput } from './input'
import { connect, type Link } from './net'
import { account, dropSession, refresh, startSync } from './account'
import { noteReplay, replayCodeOf, startReplay } from './replayPage'
import { store } from './store'
import { createChat } from './ui/chat'
import { homeScreen } from './ui/home'
import { createHud } from './ui/hud'
import { lobbyScreen } from './ui/lobby'
import { overScreen } from './ui/scoreboard'
import './ui/joining.css'
import { shopScreen } from './ui/shop'
import './ui/theme.css'

watchForCrashes()
const canvas = document.getElementById('stage') as HTMLCanvasElement
const ui = document.getElementById('ui')!
// vehicles that come from files are fetched first, so that the first tank drawn is already the finished one
await loadAuthored()
const game = createGame(canvas)
createInput(game)

let link: Link | null = null
let notice: string | null = null
let homeEl: HTMLElement | null = null
let lastPhase = ''

const screen = h('div', { class: 'screen' })
const hud = createHud(game, leave, target => link?.act({ a: 'pick', target, name: localStorage.getItem('shellfall.name') ?? '' }))
const chat = createChat()
const offline = h('p', { class: 'offline', hidden: true, role: 'status' }, t('net.lost'))
// the words the page itself carries, in the player's language
canvas.setAttribute('aria-label', t('stage.label'))
document.querySelector('meta[name="description"]')?.setAttribute('content', t('page.description'))
hud.el.hidden = true
chat.el.hidden = true
ui.append(screen, hud.el, hud.toasts, chat.el, offline)
game.toast = text => hud.toast(text)

/** set when this page was opened on a replay link: there is no room and none of the usual screens */
const replayCode = replayCodeOf(location.pathname)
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
      if (m.t === 'welcome') { store.you = m.you; store.set(m.view); game.unlock(); wearSavedLook(); startPractice() }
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
    const look = JSON.parse(localStorage.getItem('shellfall.look') ?? 'null') as { color?: number; body?: number; paint?: number; top?: number; gear?: number } | null
    if (!look) return
    const colorFree = typeof look.color === 'number' && !v.players.some(p => p.id !== me.id && p.color === look.color)
    // a paint scheme is only put back on if it is still open on this device
    const paint = typeof look.paint === 'number' && unlocked(readCounters())[look.paint] ? look.paint : undefined
    const repaint = paint !== undefined && paint !== (me.paint ?? 0)
    // the same for the two fittings: only what is still open here, and only when it differs
    const fit = (kind: 'top' | 'gear') => { const n = look[kind]; return typeof n === 'number' && unlocked(readCounters(), LOOKS[kind])[n] && n !== (me[kind] ?? 0) ? { [kind]: n } : {} }
    const refit = { ...fit('top'), ...fit('gear') }
    if ((colorFree && look.color !== me.color) || look.body !== me.body || repaint || Object.keys(refit).length) link?.act({ a: 'setup', ...(colorFree ? { color: look.color } : {}), body: look.body, ...(repaint ? { paint } : {}), ...refit })
  } catch { /* a damaged note is ignored */ }
}
let lookSent = false

/** A practice room: one easy bot and long turns, then the room screen, where the player sets it up as they like and starts it. */
let practising = false
let pendingMap: string | null = null
let editorEl: HTMLElement | null = null
function openEditor(): void {
  homeEl = null
  editorEl = editorScreen(game, canvas, {
    back: closeEditor,
    play: data => { closeEditor(); pendingMap = data; void create(localStorage.getItem('shellfall.name') || t('name.default')).then(problem => { if (problem) { pendingMap = null; notice = problem; homeEl = null; render() } }) },
  })
  screen.replaceChildren(editorEl)
}
/** a side screen that is neither a room nor the home page: the record books, or a tournament */
const cupCodeOf = () => /^\/t\/([A-Za-z]{5})\/?$/.exec(location.pathname)?.[1].toUpperCase() ?? null
function openTables(): void {
  homeEl = null
  editorEl = tablesScreen({ back: closePanel })
  screen.replaceChildren(editorEl)
}
function openProfile(): void {
  homeEl = null
  // inviting someone is making a room and sending them its link, which the lobby offers
  editorEl = profileScreen({ back: closePanel, invite: () => void create(localStorage.getItem('shellfall.name') || 'Player') })
  screen.replaceChildren(editorEl)
}
function openPrivacy(): void {
  homeEl = null
  editorEl = privacyScreen({ back: closePanel, tables: openTables })
  screen.replaceChildren(editorEl)
}
/**
 * Waiting anywhere: a panel opened over an open game's lobby. The room is not left, so the seat is kept,
 * and a small bar stays on screen with the way back to the table.
 */
let over = false, barEl: HTMLElement | null = null
function shutOver(): void {
  over = false
  barEl = null
  screen.classList.remove('waiting')
}
function openOver(what: Panel): void {
  const back = (): void => { shutOver(); render() }
  const side = (title: string, cls: string, ...body: HTMLElement[]) => h('aside', { class: `side ${cls}`, 'aria-label': title },
    h('header', { class: 'side-head' }, h('h1', null, title), h('button', { type: 'button', class: 'quiet', onclick: back }, t('editor.back'))), ...body)
  over = true
  barEl = null
  screen.classList.add('waiting')
  screen.replaceChildren(
    // inviting someone is sending them the room's link, which the table offers: making a new room here would give the seat up
    what === 'profile' ? profileScreen({ back, invite: back })
    : what === 'tables' ? tablesScreen({ back })
    : what === 'medals' ? side(t('home.medals.title'), 'medals', medalGrid(medalsWon()))
    : side(t('home.how.title'), 'how-to', ...[1, 2, 3].map(n => h('p', null, td(`wait.how.${n}`))), h('h2', null, t('help.title')), keysHelp(), h('p', { class: 'note' }, t('help.note'))))
  render()
}
/** Puts the bar on screen, in place of the one drawn for the state before. */
function drawBar(w: Wait): void {
  const next = waitBar(w, { here: () => link?.act({ a: 'here' }), back: () => { shutOver(); render() }, ring: () => audio.ready() })
  if (barEl?.isConnected) barEl.replaceWith(next)
  else screen.append(next)
  barEl = next
}
function closePanel(): void {
  editorEl = null
  if (location.pathname !== '/') history.pushState(null, '', '/')
  render()
}
function openCup(code: string): void {
  homeEl = null
  if (cupCodeOf() !== code) history.pushState(null, '', `/t/${code}`)
  const name = () => localStorage.getItem('shellfall.name') || t('name.default')
  editorEl = cupScreen(code, {
    back: closePanel,
    name,
    // into the duel's room; leaving it afterwards comes back to the draw
    play: room => { editorEl = null; cupOpen = code; void join(name(), room).then(problem => { if (problem) { cupOpen = null; openCup(code) } }) },
  })
  screen.replaceChildren(editorEl)
}
let cupOpen: string | null = null
async function startCup(name: string): Promise<string | null> {
  const code = await createCup(name)
  if (!code) return t('home.cup.failed')
  openCup(code)
  return null
}
function closeEditor(): void {
  editorEl = null
  game.edit(null)
  render()
}
function startPractice(): void {
  if (pendingMap) {
    // a room made from the map editor: put the drawn map on, and wait in the lobby for friends or bots
    const v = store.view
    if (v && v.phase === 'lobby' && v.hostId === store.you) link?.act({ a: 'map', data: pendingMap })
    pendingMap = null
  }
  if (!practising) return
  practising = false
  const v = store.view
  if (!v || v.phase !== 'lobby' || v.hostId !== store.you || v.players.length !== 1) return
  const practiceSetup = (mode: Mode) => {
    const setup = modeSetup(mode, balanceOf(v.config))
    return { rounds: setup.rounds ?? 3, turnSecs: setup.turnSecs ?? 90 }
  }
  if (pendingLevel !== null) {
    // -1 is the target range, -2 today's challenge, -3 this week's twist, -4 the guided first match; anything else is a campaign level
    const acts: Action[] = pendingLevel === -4 ? [{ a: 'addBot', skill: 1 }, { a: 'config', config: { rounds: 3, turnSecs: 90, size: 'compact', bank: false, arm: false } }, { a: 'start' }] : pendingLevel === -3 ? dailyActions(weekKey(Date.now())) : pendingLevel === -2 ? dailyActions(dayOf(Date.now())) : pendingLevel < 0 ? [{ a: 'config', config: { mode: 'range', ...practiceSetup('range') } }, { a: 'start' }] : levelActions(pendingLevel)
    for (const act of acts) link?.act(act)
    pendingLevel = null
    return
  }
  link?.act({ a: 'addBot', skill: 1 })
  // not started: the player picks a tank and the settings in the room, and presses Start when ready
  link?.act({ a: 'config', config: practiceSetup('classic') })
}

/** A campaign level: a private room set up as the level says. From a finished level it leaves that room first. */
let pendingLevel: number | null = null
async function campaign(name: string, level: number): Promise<string | null> {
  if (link) leave()
  pendingLevel = level
  const problem = await practice(name || localStorage.getItem('shellfall.name') || t('name.default'))
  if (problem) pendingLevel = null
  return problem
}

function onMessage(m: ServerMsg): void {
  noteReplay(m)
  if (m.t === 'chat') {
    // what a person typed is shown as typed; a bot's line is one of a few set phrases, sent in English
    const text = store.player(m.from)?.bot ? botText(m.text) : m.text
    chat.add({ from: m.from, name: m.name, text, mine: m.from === store.you, team: m.team, color: store.player(m.from)?.color })
    // during a match the chat box is usually shut, so the line is also shown for a moment
    if (m.from !== store.you && !hud.el.hidden) hud.toast(`${nm(m.name)}: ${nm(text.slice(0, 60))}`)
  }
  else if (m.t === 'emote') game.emote(m.from, EMOTES[m.emote] ?? '')
  else if (m.t === 'error') { hud.toast(serverText(m.why)); game.unlock() }
  else if (m.t === 'refused') {
    // the room will not have us, and asking again would not change that: back to the first screen with the reason
    if (m.why === 'session') dropSession()
    notice = m.why === 'banned'
      ? [m.until ? t('account.banned.until', { when: new Date(m.until).toLocaleString() }) : t('account.banned'), m.note ? t('account.banned.why', { why: m.note }) : ''].filter(Boolean).join(' ')
      : t(m.why === 'login' ? 'account.needLogin' : m.why === 'removed' ? 'room.removed' : 'account.expired')
    cupOpen = null
    leave()
    render()
  }
  else if (m.t !== 'pong') {
    queue.push(m)
    // nothing animates in a hidden tab, so a shot still playing there would block everything behind it
    if (document.hidden) game.skip()
    void pump()
  }
}

function enter(code: string, name: string): void {
  game.skip()
  link?.close()
  queue.length = 0
  lookSent = false
  link = connect(code, name, onMessage, status => {
    offline.hidden = status !== 'lost'
    if (status === 'gone') { notice = t('net.closed'); leave() }
  })
  game.setLink(link)
  chat.setLink(link)
  if (invitedCode() !== code) history.pushState(null, '', `/r/${code}`)
}

function leave(): void {
  game.skip() // a shot still playing would hold up the next room's messages
  // at an open game's table the seat is given up at once: a socket that only closes is taken for a dropped connection, and its seat kept a while
  const at = store.view
  if (at?.phase === 'lobby' && at.config.queue && store.me()) link?.act({ a: 'leave', id: store.you })
  link?.close()
  link = null
  game.setLink(null)
  chat.setLink(null)
  queue.length = 0
  offline.hidden = true
  if (location.pathname !== '/') history.pushState(null, '', '/')
  homeEl = null
  store.clear()
  // out of a tournament duel: back to the draw
  if (cupOpen) { const code = cupOpen; cupOpen = null; openCup(code) }
}

async function join(name: string, code: string): Promise<string | null> {
  try {
    const r = (await (await fetch(`/api/rooms/${code}`)).json()) as { exists: boolean }
    if (!r.exists) return t('net.noRoom', { code })
    enter(code, name)
    return null
  } catch {
    return t('net.unreachable')
  }
}

/** Joins and waits to see whether a seat came of it: a room can fill, or turn out not to be open, between the pick and the join. */
async function seat(name: string, code: string): Promise<string | null> {
  const problem = await join(name, code)
  if (problem) return problem
  for (let i = 0; i < 50 && !store.view; i++) await new Promise(r => setTimeout(r, 100))
  if (store.view && store.me()) return null
  leave()
  return t('net.noSeat')
}

async function create(name: string): Promise<string | null> {
  try {
    const r = (await (await fetch('/api/rooms', { method: 'POST' })).json()) as { code?: string; error?: string }
    if (!r.code) return t(r.error === 'closed for now' ? 'net.shut' : 'net.cannotCreate')
    enter(r.code, name)
    return null
  } catch {
    return t('net.unreachable')
  }
}

async function practice(name: string): Promise<string | null> {
  practising = true
  const problem = await create(name)
  if (problem) practising = false
  return problem
}

function render(): void {
  if (replayCode) return
  const v = store.view
  const inMatch = !!v && (v.phase === 'playing' || v.phase === 'resolving')
  // a panel open over an open game's lobby closes by itself when the match begins, the seat is lost or the room is left
  const wait = over ? waitOf(v, store.you) : null
  if (over && !wait) shutOver()
  hud.el.hidden = !inMatch
  // from the first round to the last, shop included, the screen stays on
  keepAwake(!!v && v.phase !== 'lobby' && v.phase !== 'over')
  // the chat button would sit on top of a panel opened over the room
  chat.el.hidden = !v || over
  chat.setTeams(!!v?.config.teams && store.me()?.team !== undefined)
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
        if (mine.score >= top) { rec.won++; buzz('win') }
        localStorage.setItem('shellfall.record', JSON.stringify(rec))
      }
      if (mine && lastPhase && v.config.daily) {
        // today's challenge: the best score of the day, kept on this device
        const before = dailyBest(v.config.daily), best = Math.max(before ?? 0, mine.score)
        localStorage.setItem(isWeek(v.config.daily) ? 'shellfall.weekly' : 'shellfall.daily', JSON.stringify({ day: v.config.daily, best }))
        setTimeout(() => hud.toast(t(`${isWeek(v.config.daily) ? 'weekly' : 'daily'}.${before !== null && mine.score <= before ? 'same' : 'best'}`, { score: mine.score, best: before ?? mine.score })), 600)
      }
      if (mine && lastPhase && v.config.campaign != null) {
        // the best stars for each level, kept on this device
        const best = campaignStars()
        best[v.config.campaign] = Math.max(best[v.config.campaign] ?? 0, stars(v, store.you))
        localStorage.setItem('shellfall.campaign', JSON.stringify(best))
      }
      if (mine && lastPhase) {
        // medals: anything new is added to the tally and announced
        const have = medalsWon(), fresh = earned(v, store.you, campaignStars()).filter(id => !have.includes(id))
        justWon.ids = fresh
        if (fresh.length) {
          localStorage.setItem('shellfall.medals', JSON.stringify([...have, ...fresh]))
          fresh.forEach((id, i) => setTimeout(() => { audio.medal(); hud.toast(t('medal.won', { name: MEDALS.some(k => k.id === id) ? td(`medal.${id}.name`) : id })) }, 1200 + i * 2200))
        }
      }
      // the match has paid into the bank: have the new figure ready for the first screen
      if (account()) setTimeout(() => void refresh(), 1500)
      if (!mine || mine.score >= top) audio.win()
      else audio.lose()
    }
    if (v.phase === 'shop') audio.ready()
    lastPhase = v.phase
  }
  if (!v) {
    lastPhase = ''
    if (editorEl) return
    if (!link && !homeEl) {
      homeEl = homeScreen({ create, join, seat, practice, campaign, range: name => campaign(name, -1), learn: name => campaign(name, -4), daily: name => campaign(name, -2), weekly: name => campaign(name, -3), editor: openEditor, profile: openProfile, tables: openTables, privacy: openPrivacy, cup: startCup }, invitedCode(), notice)
      notice = null
      screen.replaceChildren(homeEl)
    } else if (link && !homeEl) screen.replaceChildren(h('p', { class: 'joining' }, t('net.joining')))
    return
  }
  homeEl = null
  const mine = store.me()
  // the tank as it was last chosen, in the room or in the supply stop before the first round
  if ((v.phase === 'lobby' || firstStop(v)) && mine && lookSent) localStorage.setItem('shellfall.look', JSON.stringify({ color: mine.color, body: mine.body, paint: mine.paint ?? 0, top: mine.top ?? 0, gear: mine.gear ?? 0 }))
  if (inMatch) { screen.replaceChildren(); hud.update(); return }
  if (!link) return
  // elsewhere with a seat kept: the panel stays as it is, and only the bar follows the table
  if (wait) { drawBar(wait); return }
  // keep the keyboard where it was when a panel is redrawn
  const focus = document.activeElement instanceof HTMLElement ? [...screen.querySelectorAll('button,select,input')].indexOf(document.activeElement) : -1
  const scroll = screen.firstElementChild?.scrollTop ?? 0
  screen.replaceChildren(v.phase === 'lobby' ? lobbyScreen(link, leave, openOver, () => enter(v.code, localStorage.getItem('shellfall.name') || t('name.default'))) :v.phase === 'shop' ? shopScreen(link) : overScreen(link, leave, level => void campaign('', level)))
  if (screen.firstElementChild) screen.firstElementChild.scrollTop = scroll
  if (focus >= 0) (screen.querySelectorAll('button,select,input')[focus] as HTMLElement | undefined)?.focus()
}

store.subscribe(render)
startSync()
setInterval(() => {
  hud.tick()
  const c = screen.querySelector('[data-clock]')
  if (c) c.textContent = t('unit.secs', { n: store.secondsLeft() })
}, 200)
document.addEventListener('visibilitychange', () => { if (document.hidden) game.skip() })
window.addEventListener('popstate', () => {
  const code = invitedCode()
  if (!code && link) leave()
  else if (code && !link) { homeEl = null; render() }
})

const invited = invitedCode(), savedName = localStorage.getItem('shellfall.name')
if (replayCode) void startReplay(game, ui, replayCode)
else if (cupCodeOf()) openCup(cupCodeOf()!)
else if (invited && savedName) {
  // coming back to a room you were in (a reload, or a second visit): go straight in
  render()
  void join(savedName, invited).then(problem => { if (problem) { notice = problem; leave() } })
  screen.replaceChildren(h('p', { class: 'joining' }, t('net.joining')))
} else render()

// the loading screen goes once the scene has had a moment to draw its first frames
requestAnimationFrame(() => requestAnimationFrame(() => {
  const splash = document.getElementById('splash')
  if (!splash) return
  splash.style.opacity = '0'
  setTimeout(() => splash.remove(), 550)
}))
