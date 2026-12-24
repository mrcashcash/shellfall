import { LEVELS } from '../../shared/campaign'
import { MEDALS } from '../../shared/achievements'
import { dayOf, twistOf, weekKey } from '../../shared/daily'
import { campaignStars, dailyBest, medalsWon } from '../progress'
import { h } from '../dom'
import { LANGS, lang, nm, setLang, t, td, type Lang } from '../i18n'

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
  privacy(): void
  /** start a tournament and go to its page */
  cup(name: string): Promise<string | null>
  /** alone on the target range */
  range(name: string): Promise<string | null>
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

/** The first screen: pick a name, then create a room or join one by code. */
export function homeScreen(act: HomeActions, invited: string | null, notice: string | null): HTMLElement {
  const name = h('input', { id: 'name', maxLength: 16, autocomplete: 'nickname', placeholder: t('name.default'), value: localStorage.getItem('shellfall.name') ?? '' })
  const code = h('input', { id: 'code', maxLength: 5, autocapitalize: 'characters', autocomplete: 'off', placeholder: 'ABCDE', dir: 'ltr', value: invited ?? '', class: 'code' })
  const err = h('p', { class: 'err', role: 'alert' }, notice ?? '')
  const who = () => {
    const n = name.value.trim() || t('name.default')
    localStorage.setItem('shellfall.name', n)
    return n
  }
  const go = async (btn: HTMLButtonElement, fn: () => Promise<string | null>) => {
    btn.disabled = true
    err.textContent = ''
    const problem = await fn()
    if (problem) err.textContent = problem
    btn.disabled = false
  }
  const createBtn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => go(createBtn, () => act.create(who())) }, t('home.create'))
  // quick match: join a room with a seat, or open a public one and wait there. A room can fill between the pick and the join, so it asks again
  const quickBtn: HTMLButtonElement = h('button', { type: 'button', class: 'primary', onclick: () => go(quickBtn, async () => {
    const skip: string[] = []
    for (let tries = 0; tries < 3; tries++) {
      const r = (await (await fetch('/api/quick', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ skip }) })).json().catch(() => ({}))) as { code?: string }
      if (!r.code) break
      const problem = await act.seat(who(), r.code)
      if (!problem) return null
      skip.push(r.code)
    }
    return t('home.quick.none')
  }) }, t('home.quick'))
  const practiceBtn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => go(practiceBtn, () => act.practice(who())) }, t('home.practice'))
  // the campaign: ten set matches, each opened by winning the one before
  const best = campaignStars(), open = (i: number) => i === 0 || (best[i - 1] ?? 0) > 0
  const levels = h('ol', { class: 'levels', hidden: true }, LEVELS.map((_, i) => {
    const btn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', disabled: !open(i), onclick: () => go(btn, () => act.campaign(who(), i)) },
      h('strong', null, t('home.level.title', { n: i + 1, name: td(`level.${i}.name`) })),
      h('span', { class: 'stars', 'aria-label': t('stars.label', { n: best[i] ?? 0 }) }, '★'.repeat(best[i] ?? 0) + '☆'.repeat(3 - (best[i] ?? 0))),
      h('span', { class: 'blurb' }, open(i) ? td(`level.${i}.blurb`) : t('home.level.locked')))
    return h('li', null, btn)
  }))
  const won = best.filter(n => n > 0).length
  const campaignBtn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', 'aria-expanded': 'false', onclick: () => {
    levels.hidden = !levels.hidden
    campaignBtn.setAttribute('aria-expanded', String(!levels.hidden))
  } }, won ? t('home.campaign.progress', { won, total: LEVELS.length }) : t('home.campaign'))
  const got = medalsWon()
  const medals = h('details', { class: 'medals' },
    h('summary', null, t('home.medals', { won: got.filter(id => MEDALS.some(k => k.id === id)).length, total: MEDALS.length })),
    h('ul', null, MEDALS.map(k => h('li', { class: got.includes(k.id) ? 'won' : '' }, h('strong', null, td(`medal.${k.id}.name`)), h('span', null, td(`medal.${k.id}.how`))))))
  // the walk-through again: the target range, with the step-by-step pointers switched back on
  const howBtn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => go(howBtn, () => {
    localStorage.removeItem('shellfall.coached')
    window.dispatchEvent(new Event('shellfall:tutorial'))
    return act.range(who())
  }) }, t('home.how'))
  const rangeBtn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => go(rangeBtn, () => act.range(who())) }, t('home.range'))
  const week = weekKey(Date.now()), weeks = dailyBest(week)
  const weeklyBtn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', title: t(`twist.${twistOf(week)}.desc`), onclick: () => go(weeklyBtn, () => act.weekly(who())) },
    t(weeks === null ? 'home.weekly' : 'home.weekly.best', { twist: t(`twist.${twistOf(week)}`), best: weeks ?? 0 }))
  const todays = dailyBest(dayOf(Date.now()))
  const dailyBtn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => go(dailyBtn, () => act.daily(who())) },
    todays === null ? t('home.daily') : t('home.daily.best', { best: todays }))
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

  // open lobbies, refreshed while this screen is up
  const rooms = h('div', { class: 'card open', hidden: true })
  const refresh = async () => {
    if (!rooms.isConnected && rooms.dataset.ready) return clearInterval(timer)
    rooms.dataset.ready = '1'
    try {
      const r = (await (await fetch('/api/rooms')).json()) as { rooms?: { code: string; host: string; players: number; seats: number; map: string; teams: boolean; mode?: string; rounds?: number; custom?: boolean }[] }
      const list = r.rooms ?? []
      rooms.hidden = list.length === 0
      rooms.replaceChildren(h('h2', null, t('home.rooms')), h('ul', null, list.map(o => {
        const btn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => go(btn, () => act.join(who(), o.code)) }, t('home.rooms.join'))
        return h('li', null, h('span', null, h('b', null, t('home.rooms.host', { name: nm(o.host) })), h('small', null, ' ' + t(o.teams ? 'home.rooms.count.teams' : 'home.rooms.count', { players: o.players, seats: o.seats })),
          o.mode ? h('small', { class: 'detail' }, t(o.custom ? 'home.rooms.detail.custom' : 'home.rooms.detail', { mode: td(`mode.${o.mode}.name`), rounds: o.rounds ?? 0 })) : null), btn)
      })))
    } catch { /* the list is a nicety; the code box still works */ }
  }
  const timer = window.setInterval(refresh, 8000)
  void refresh()

  // the language: each one is listed under its own name, and choosing one redraws the whole page in it
  const language = h('label', { class: 'pick lang' }, t('home.lang'), h('select', {
    onchange: (e: Event) => { setLang((e.target as HTMLSelectElement).value as Lang); location.reload() },
  }, (Object.keys(LANGS) as Lang[]).map(l => h('option', { value: l, selected: l === lang(), lang: l }, LANGS[l]))))

  const cupBtn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => go(cupBtn, () => act.cup(who())) }, t('home.cup'))

  return h('main', { class: 'home' },
    h('h1', null, 'Shellfall'),
    h('p', { class: 'pitch' }, t('home.pitch')),
    h('div', { class: 'card' },
      h('label', { for: 'name' }, t('home.name')), name,
      invited ? [form, h('p', { class: 'or' }, t('home.or.own')), createBtn] : [quickBtn, createBtn, h('p', { class: 'or' }, t('home.or.join')), form],
      practiceBtn,
      howBtn,
      rangeBtn,
      dailyBtn,
      weeklyBtn,
      campaignBtn,
      h('button', { type: 'button', class: 'quiet', onclick: () => act.editor() }, t('home.editor')),
      cupBtn,
      h('button', { type: 'button', class: 'quiet', onclick: () => act.tables() }, t('home.tables')),
      h('button', { type: 'button', class: 'link', onclick: () => act.privacy() }, t('privacy.title')),
      err,
      levels,
    ),
    medals,
    rooms,
    h('p', { class: 'hint' }, t('home.hint')),
    record(),
    language,
  )
}
