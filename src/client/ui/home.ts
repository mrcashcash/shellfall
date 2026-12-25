import { art } from './art'
import { accountBar } from './accountBar'
import { fetchMe, medalGrid } from './profile'
import { auth } from '../net'
import { LEVELS } from '../../shared/campaign'
import { MEDALS } from '../../shared/achievements'
import { dayOf, twistOf, weekKey } from '../../shared/daily'
import { campaignStars, dailyBest, medalsWon } from '../progress'
import { h } from '../dom'
import { LANGS, lang, nm, setLang, t, td, type Lang } from '../i18n'
import { TABS, TILES, firstTab, type Tab, type Tile } from './menu'
import { sizeNote, waitingAt } from './openGame'
import { QUEUES, queueOf, type Queue } from '../../shared/queue'
import './home.css'

export interface HomeActions {
  create(name: string): Promise<string | null>
  join(name: string, code: string): Promise<string | null>
  /** a private room with one easy bot, started at once */
  practice(name: string): Promise<string | null>
  /** a private room set up as one campaign level */
  campaign(name: string, level: number): Promise<string | null>
  /** today's challenge: one set match a day, the same for everyone */
  daily(name: string): Promise<string | null>
  /** join, and report a problem unless a seat came of it */
  seat(name: string, code: string): Promise<string | null>
  weekly(name: string): Promise<string | null>
  /** draw your own map */
  editor(): void
  /** the record books */
  tables(): void
  /** the player's own page */
  profile(): void
  privacy(): void
  /** start a tournament and go to its page */
  cup(name: string): Promise<string | null>
  /** alone on the target range */
  range(name: string): Promise<string | null>
  /** the guided first match: one easy bot, three rounds, the pointers on */
  learn(name: string): Promise<string | null>
}

function record(): HTMLElement | null {
  try {
    const r = JSON.parse(localStorage.getItem('shellfall.record') ?? 'null') as { played: number; won: number } | null
    if (!r || !r.played) return null
    return h('p', { class: 'hint' }, t('home.record', {
      wins: r.won === 1 ? t('count.win.one') : t('count.win.many', { n: r.won }),
      matches: r.played === 1 ? t('count.match.one') : t('count.match.many', { n: r.played }),
    }))
  } catch { return null }
}

/** The first screen: pick a name, then play online, play alone, or look at the extras, each on its own tab. */
export function homeScreen(act: HomeActions, invited: string | null, notice: string | null): HTMLElement {
  const name = h('input', { id: 'name', maxLength: 16, autocomplete: 'nickname', placeholder: t('name.default'), value: localStorage.getItem('shellfall.name') ?? '',
    // kept as typed, so the profile and a club know the name before the first room is joined
    onchange: () => { const n = name.value.trim(); if (n) localStorage.setItem('shellfall.name', n) } })
  const code = h('input', { id: 'code', maxLength: 5, autocapitalize: 'characters', autocomplete: 'off', placeholder: 'ABCDE', dir: 'ltr', value: invited ?? '', class: 'code' })
  const err = h('p', { class: 'err', role: 'alert' }, notice ?? '')
  const who = () => {
    const n = name.value.trim() || t('name.default')
    localStorage.setItem('shellfall.name', n)
    return n
  }
  const go = async (btn: HTMLButtonElement, fn: () => Promise<string | null>) => {
    btn.disabled = true
    btn.classList.add('busy')
    err.textContent = ''
    const problem = await fn()
    if (problem) err.textContent = problem
    btn.disabled = false
    btn.classList.remove('busy')
  }

  // ---------- online ----------
  const createBtn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => go(createBtn, () => act.create(who())) }, t('home.create'))
  // quick match: join a room with a seat, or open a public one and wait there. A room can fill between the pick and the join, so it asks again
  const findSeat = async (url: string): Promise<string | null> => {
    const skip: string[] = []
    for (let tries = 0; tries < 3; tries++) {
      const r = (await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...auth(), skip }) })).json().catch(() => ({}))) as { code?: string; error?: string }
      if (r.error === 'closed for now') return t('net.shut')
      if (r.error === 'that table is for beginners') return td('open.rookie.refused')
      if (!r.code) break
      const problem = await act.seat(who(), r.code)
      if (!problem) return null
      skip.push(r.code)
    }
    return t('home.quick.none')
  }
  const quickBtn: HTMLButtonElement = h('button', { type: 'button', class: 'primary', onclick: () => go(quickBtn, () => findSeat('/api/quick')) }, t('home.quick'))
  const joinBtn: HTMLButtonElement = h('button', { type: 'submit', class: invited ? 'primary' : 'quiet' }, invited ? t('home.join.code', { code: invited }) : t('home.join'))
  const form = h('form', {
    class: 'join',
    onsubmit: (e: Event) => {
      e.preventDefault()
      const c = code.value.trim().toUpperCase()
      if (!/^[A-Z]{5}$/.test(c)) { err.textContent = t('home.code.bad'); return }
      void go(joinBtn, () => act.join(who(), c))
    },
  }, h('label', { for: 'code' }, t('home.code.label')), h('div', { class: 'row' }, code, joinBtn))

  // open games: rooms nobody hosts, which begin by themselves. One button a kind, taking a seat the way quick match does
  const waits = new Map<string, HTMLElement>()
  const today = dayOf(Date.now())
  const kind = (q: Queue) => {
    const note = sizeNote(q, today)
    const btn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => go(btn, () => findSeat(`/api/queue/${q.id}`)) }, h('strong', null, td(`open.${q.id}.name`)), h('span', null, td(note.key, note.args)),
      waits.set(q.id, h('small', null, td('open.nobody'))).get(q.id)!)
    return btn
  }
  // the three sizes on one line; under them the tables with a rule of their own, two to a line so their names fit a phone
  const special = (q: Queue) => !!q.teams || !!q.mode || q.max !== undefined
  const openGames = h('div', { class: 'open-games' }, h('h3', null, td('open.heading')),
    h('div', { class: 'kinds' }, QUEUES.filter(q => !special(q)).map(kind)),
    QUEUES.some(special) && h('div', { class: 'kinds more' }, QUEUES.filter(special).map(kind)))

  // open lobbies, refreshed while this screen is up
  const rooms = h('div', { class: 'open', hidden: true })
  const refresh = async () => {
    if (!rooms.isConnected && rooms.dataset.ready) return clearInterval(timer)
    rooms.dataset.ready = '1'
    try {
      const r = (await (await fetch('/api/rooms')).json()) as { rooms?: { code: string; host: string; players: number; seats: number; map: string; teams: boolean; mode?: string; rounds?: number; custom?: boolean; queue?: string; watch?: boolean }[] }
      const list = r.rooms ?? []
      for (const [id, el] of waits) {
        const n = waitingAt(list, id)
        el.textContent = n ? td('open.waiting', { n }) : td('open.nobody')
      }
      rooms.hidden = list.length === 0
      rooms.replaceChildren(h('h3', null, t('home.rooms')), h('ul', null, list.map(o => {
        const btn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet tiny', onclick: () => go(btn, () => act.join(who(), o.code)) }, o.watch ? td('home.rooms.watch') : t('home.rooms.join'))
        return h('li', null, h('span', null, h('b', null, queueOf(o.queue) ? td(`open.${o.queue}.name`) : t('home.rooms.host', { name: nm(o.host) })), h('small', null, ' ' + t(o.teams ? 'home.rooms.count.teams' : 'home.rooms.count', { players: o.players, seats: o.seats })),
          o.mode ? h('small', { class: 'detail' }, t(o.custom ? 'home.rooms.detail.custom' : 'home.rooms.detail', { mode: td(`mode.${o.mode}.name`), rounds: o.rounds ?? 0 })) : null), btn)
      })))
    } catch { /* the list is a nicety; the code box still works */ }
  }
  const timer = window.setInterval(refresh, 8000)
  void refresh()

  // ---------- the tiles of the other two tabs ----------
  // the campaign: ten set matches, each opened by winning the one before
  const best = campaignStars(), open = (i: number) => i === 0 || (best[i - 1] ?? 0) > 0
  const won = best.filter(n => n > 0).length
  const got = medalsWon(), medalCount = got.filter(id => MEDALS.some(k => k.id === id)).length
  const week = weekKey(Date.now()), weeks = dailyBest(week), twist = t(`twist.${twistOf(week)}`)
  const todays = dailyBest(dayOf(Date.now()))
  const title: Record<Tile, string> = {
    practice: t('home.practice.title'), campaign: t('home.campaign.title'), daily: t('home.daily.title'), weekly: t('home.weekly.title'),
    range: t('home.range.title'), how: t('home.how.title'), editor: t('home.editor'), cup: t('home.cup'), tables: t('home.tables'), medals: t('home.medals.title'), profile: t('home.profile.title'),
  }
  const desc: Record<Tile, string> = {
    practice: t('home.practice.desc'),
    campaign: won ? t('home.won', { won, total: LEVELS.length }) : t('home.campaign.desc'),
    daily: todays === null ? t('home.daily.desc') : t('home.best', { best: todays }),
    weekly: weeks === null ? t('home.weekly.desc', { twist }) : t('home.weekly.desc.best', { twist, best: weeks }),
    range: t('home.range.desc'), how: t('home.how.desc'), editor: t('home.editor.desc'), cup: t('home.cup.desc'), tables: t('home.tables.desc'),
    medals: t('home.medals.desc', { won: medalCount, total: MEDALS.length }),
    profile: t('home.profile.desc'),
  }
  const run: Record<Tile, (btn: HTMLButtonElement) => void> = {
    practice: b => void go(b, () => act.practice(who())),
    campaign: () => into('solo', levels),
    daily: b => void go(b, () => act.daily(who())),
    weekly: b => void go(b, () => act.weekly(who())),
    range: b => void go(b, () => act.range(who())),
    // the walk-through again: a short match against one easy bot, with the step-by-step pointers switched back on
    how: b => void go(b, () => {
      window.dispatchEvent(new Event('shellfall:tutorial'))
      return act.learn(who())
    }),
    editor: () => act.editor(),
    cup: b => void go(b, () => act.cup(who())),
    tables: () => act.tables(),
    profile: () => act.profile(),
    medals: () => into('more', medals),
  }
  const tile = (id: Tile) => {
    const btn: HTMLButtonElement = h('button', { type: 'button', class: 'tile', style: `--art:url(${art('menu', id)})`, title: id === 'weekly' ? t(`twist.${twistOf(week)}.desc`) : undefined, onclick: () => run[id](btn) },
      h('strong', null, title[id]), h('span', null, desc[id]))
    return h('li', null, btn)
  }

  // a list that takes a tab over, with the way back at its head
  const sub = (heading: string, list: HTMLElement) => {
    const back: HTMLButtonElement = h('button', { type: 'button', class: 'quiet tiny', onclick: () => out() }, t('editor.back'))
    return h('div', { class: 'sub', hidden: true }, h('div', { class: 'sub-head' }, back, h('h3', null, heading)), list)
  }
  const levels = sub(title.campaign, h('ol', { class: 'levels' }, LEVELS.map((_, i) => {
    const btn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', disabled: !open(i), onclick: () => go(btn, () => act.campaign(who(), i)) },
      h('strong', null, t('home.level.title', { n: i + 1, name: td(`level.${i}.name`) })),
      h('span', { class: 'stars', 'aria-label': t('stars.label', { n: best[i] ?? 0 }) }, '★'.repeat(best[i] ?? 0) + '☆'.repeat(3 - (best[i] ?? 0))),
      h('span', { class: 'blurb' }, open(i) ? td(`level.${i}.blurb`) : t('home.level.locked')))
    return h('li', null, btn)
  })))
  const medals = sub(t('home.medals', { won: medalCount, total: MEDALS.length }),
    medalGrid(got))

  // the language: each one is listed under its own name, and choosing one redraws the whole page in it
  const language = h('label', { class: 'pick lang' }, t('home.lang'), h('select', {
    onchange: (e: Event) => { setLang((e.target as HTMLSelectElement).value as Lang); location.reload() },
  }, (Object.keys(LANGS) as Lang[]).map(l => h('option', { value: l, selected: l === lang(), lang: l }, LANGS[l]))))

  const grid = { solo: h('ul', { class: 'tiles' }, TILES.solo.map(tile)), more: h('ul', { class: 'tiles' }, TILES.more.map(tile)) }
  const foot = h('div', { class: 'foot' }, Object.keys(LANGS).length > 1 && language, h('button', { type: 'button', class: 'link', onclick: () => act.privacy() }, t('privacy.title')))
  const panes: Record<Tab, HTMLElement> = {
    online: h('div', { class: 'pane' }, invited ? [form, h('p', { class: 'or' }, t('home.or.own')), createBtn] : [quickBtn, createBtn, h('p', { class: 'or' }, t('home.or.join')), form], openGames, rooms),
    solo: h('div', { class: 'pane' }, grid.solo, levels),
    more: h('div', { class: 'pane' }, grid.more, medals, foot),
  }
  let shown: { tab: 'solo' | 'more'; el: HTMLElement } | null = null
  const out = () => {
    if (!shown) return
    shown.el.hidden = true
    grid[shown.tab].hidden = false
    if (shown.tab === 'more') foot.hidden = false
    ;(grid[shown.tab].querySelector('button') as HTMLButtonElement | null)?.focus()
    shown = null
  }
  const into = (tab: 'solo' | 'more', el: HTMLElement) => {
    shown = { tab, el }
    grid[tab].hidden = true
    if (tab === 'more') foot.hidden = true
    el.hidden = false
    ;(el.querySelector('button') as HTMLButtonElement | null)?.focus()
  }

  const tabButtons = {} as Record<Tab, HTMLButtonElement>
  const pick = (tab: Tab, focus = false) => {
    out()
    for (const k of TABS) {
      panes[k].hidden = k !== tab
      tabButtons[k].setAttribute('aria-selected', String(k === tab))
      tabButtons[k].tabIndex = k === tab ? 0 : -1
    }
    if (focus) tabButtons[tab].focus()
    try { localStorage.setItem('shellfall.tab', tab) } catch { /* the choice just is not remembered */ }
  }
  const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Shellfall', onkeydown: (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const now = TABS.findIndex(k => tabButtons[k].getAttribute('aria-selected') === 'true')
    const dir = document.documentElement.dir === 'rtl' ? -step : step
    pick(TABS[(now + dir + TABS.length) % TABS.length], true)
  } }, TABS.map(k => (tabButtons[k] = h('button', { type: 'button', role: 'tab', id: `tab-${k}`, onclick: () => pick(k) }, t(`home.tab.${k}`)))))
  for (const k of TABS) { panes[k].setAttribute('role', 'tabpanel'); panes[k].setAttribute('aria-labelledby', `tab-${k}`) }
  let saved: string | null = null
  try { saved = localStorage.getItem('shellfall.tab') } catch { /* opens on the first tab */ }
  pick(firstTab(invited, saved))

  // the level the server keeps for this player, shown by the name once it is known; it opens the profile
  const level: HTMLButtonElement = h('button', { type: 'button', class: 'lv', hidden: true, onclick: () => act.profile() })
  void fetchMe().then(me => { if (me) { level.textContent = t('home.level', { n: me.level }); level.title = t('home.profile.title'); level.hidden = false } })

  return h('main', { class: 'home' },
    h('h1', null, 'Shellfall'),
    h('p', { class: 'pitch' }, t('home.pitch')),
    h('div', { class: 'card' },
      accountBar(),
      h('label', { for: 'name' }, t('home.name')), h('div', { class: 'name-row' }, name, level),
      tabs,
      panes.online, panes.solo, panes.more,
      err,
    ),
    h('p', { class: 'hint' }, t('home.hint')),
    record(),
  )
}
