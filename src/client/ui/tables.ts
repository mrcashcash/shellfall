import { confirmBox, copyBox } from './dialog'
import { BOARD_TABS, boardCell, boardColumns, boardUrl, type BoardTab } from '../../shared/boardRows'
import type { Rank, TierId } from '../../shared/tiers'
import type { CupView } from '../../shared/tournament'
import { audio } from '../audio'
import { CLUB_MAX, clubs, recordOf, type ClubRow, type ClubSort } from '../clubs'
import { h } from '../dom'
import { nm, t, td } from '../i18n'
import { auth, myId } from '../net'
import { clubScreen } from './club'
import { fetchMe } from './profile'
import { clubTag, rankBadge } from './rankBadge'

type Row = Record<string, unknown>
const DIVISIONS = [0, 1, 2, 3] as const
/** The clubs' table is one more tab here, though its rows come from the clubs' own list and not from the record books. */
type Tab = BoardTab | 'clubs'
const TABS: readonly Tab[] = [...BOARD_TABS, 'clubs']

/** The rank a row carries, or null when it has none to show (the challenge tables, or a row from an older server). */
function rowRank(r: Row): Pick<Rank, 'tier' | 'division' | 'placed'> | null {
  if (typeof r.tier !== 'string') return null
  // an odd division draws as the lowest one, never as a broken plate
  return { tier: r.tier as TierId, division: DIVISIONS.find(d => d === r.division) ?? 3, placed: r.placed === true }
}

/** The record books: ratings of all time, this week's and this season's tables, the best shots, and the challenges. */
export function tablesScreen(act: { back(): void }, start: Tab = 'all'): HTMLElement {
  let tab: Tab = start, me = ''
  /** the order of the clubs' table: by points, or by club matches won */
  let order: ClubSort = 'points'
  void myId().then(id => { me = id; void load() })
  const body = h('div', { class: 'table-body', role: 'status' }, t('tables.loading'))
  const noteText = (): string => (tab === 'clubs' ? td('club.points.note') : t(tab === 'marksman' ? 'tables.note.marksman' : 'tables.note'))
  const note = h('p', { class: 'note' }, noteText())
  const tabs = h('div', { class: 'tools', role: 'group', 'aria-label': t('tables.title') }, TABS.map(id => {
    const b: HTMLButtonElement = h('button', { type: 'button', class: id === tab ? 'on' : '', 'aria-pressed': String(id === tab), onclick: () => {
      tab = id
      for (const el of tabs.children) { el.classList.toggle('on', el === b); el.setAttribute('aria-pressed', String(el === b)) }
      note.textContent = noteText()
      void load()
    } }, td(`tables.tab.${id}`))
    return b
  }))
  const honours = h('div', { class: 'honours' })
  /** A club's page takes this screen's place, and coming back opens the clubs' table afresh. Whose club is mine is asked first, so that my own opens as mine. */
  async function openClub(id: string): Promise<void> {
    const mine = (await fetchMe())?.club?.id ?? null
    if (!root.isConnected) return
    const club = clubScreen({ at: 'club', id }, mine, { back: () => club.replaceWith(tablesScreen(act, 'clubs')) })
    root.replaceWith(club)
  }
  /** The best 50 clubs, by points or by club matches won. A row's name is the way to that club's page. */
  async function loadClubs(): Promise<void> {
    const asked = order
    honours.replaceChildren(h('div', { class: 'tools', role: 'group', 'aria-label': td('tables.clubs.order') }, (['points', 'wins'] as const).map(o =>
      h('button', { type: 'button', class: o === order ? 'on' : '', 'aria-pressed': String(o === order), onclick: () => { order = o; void loadClubs() } }, td(`tables.clubs.order.${o}`)))))
    const got = await clubs.list('', order)
    if (tab !== 'clubs' || asked !== order) return
    if ('error' in got) { body.replaceChildren(h('p', { class: 'note' }, t('tables.failed'))); return }
    const rows: ClubRow[] = Array.isArray(got.clubs) ? got.clubs : []
    if (!rows.length) { body.replaceChildren(h('p', { class: 'note' }, td('club.list.none'))); return }
    const wins = asked === 'wins'
    body.replaceChildren(h('table', null,
      h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, td('tables.club')), wins ? [h('th', { class: 'num' }, td('tables.clubs.won')), h('th', { class: 'num' }, td('tables.clubs.lost'))] : h('th', { class: 'num' }, td('club.stat.members')), h('th', { class: 'num' }, td('club.stat.points')))),
      h('tbody', null, rows.map((c, i) => h('tr', null, h('td', null, String(i + 1)),
        h('td', null, h('span', { class: 'who' }, clubTag(String(c.tag), c.colour),
          h('button', { type: 'button', class: 'link', 'aria-label': td('club.view.label', { name: nm(String(c.name)) }), onclick: () => void openClub(c.id) }, nm(String(c.name))))),
        // six columns do not fit a phone: by wins the record stands where the members do
        wins ? [h('td', { class: 'num' }, String(recordOf(c).wins)), h('td', { class: 'num' }, String(recordOf(c).losses))] : h('td', { class: 'num' }, `${Math.round(Number(c.members) || 0)} / ${CLUB_MAX}`),
        h('td', { class: 'num' }, boardCell(c as unknown as Row, 'points')))))))
  }
  async function load(): Promise<void> {
    if (tab === 'clubs') return loadClubs()
    const asked = tab
    try {
      const got = (await (await fetch(boardUrl(tab, Date.now()))).json()) as { rows?: Row[]; last?: { place: number; name: string }[] }
      const rows = Array.isArray(got.rows) ? got.rows : []
      if (asked !== tab) return
      const challenge = tab === 'daily' || tab === 'twist'
      // last season's top places stand above this season's table
      honours.replaceChildren(...(tab === 'season' && got.last?.length ? [h('p', { class: 'note' }, t('tables.lastSeason', { names: got.last.map(p => `${p.place}. ${nm(p.name)}`).join('   ') }))] : []))
      if (!rows.length) { body.replaceChildren(h('p', { class: 'note' }, t(challenge ? 'tables.empty.daily' : tab === 'marksman' ? 'tables.empty.marksman' : 'tables.empty'))); return }
      const cols = boardColumns(tab)
      body.replaceChildren(h('table', null,
        h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, t('tables.player')), cols.map(c => h('th', { class: c.num ? 'num' : '' }, td(c.label))))),
        h('tbody', null, rows.map((r, i) => {
          const rank = challenge ? null : rowRank(r)
          return h('tr', { class: r.id === me ? 'you' : '' }, h('td', null, String(i + 1)),
            h('td', null, h('span', { class: 'who' }, rank && rankBadge(rank, 'small'), nm(typeof r.name === 'string' ? r.name : ''))),
            cols.map(c => h('td', { class: c.num ? 'num' : '' }, boardCell(r, c.key))))
        }))))
    } catch { if (asked === tab) body.replaceChildren(h('p', { class: 'note' }, t('tables.failed'))) }
  }
  const forget: HTMLButtonElement = h('button', { type: 'button', class: 'link', onclick: async () => {
    if (!(await confirmBox(t('tables.forget.confirm'), t('tables.forget'), { danger: true }))) return
    forget.disabled = true
    try {
      const r = await fetch('/api/forget', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(auth()) })
      forget.textContent = t(r.ok ? 'tables.forget.done' : 'tables.failed')
      if (r.ok) void load()
    } catch { forget.textContent = t('tables.failed') }
    forget.disabled = false
  } }, t('tables.forget'))
  const root = h('aside', { class: 'side tables', 'aria-label': t('tables.title') },
    h('header', { class: 'side-head' }, h('h1', null, t('tables.title')), h('button', { type: 'button', class: 'quiet', onclick: () => act.back() }, t('editor.back'))),
    tabs,
    honours,
    note,
    body,
    forget,
  )
  return root
}

/** One tournament: who is in, the draw as it stands, and the way to your next match. */
export function cupScreen(code: string, act: { back(): void; play(room: string): void; name(): string }): HTMLElement {
  const body = h('div', { class: 'cup-body', role: 'status' }, t('tables.loading'))
  const title = h('h1', null, t('cup.title'))
  const post = async (path: string): Promise<CupView | { error: string }> =>
    (await (await fetch(`/api/tournaments/${code}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...auth(), name: act.name() }) })).json()) as CupView | { error: string }
  const show = (v: CupView | { error: string }) => {
    if ('error' in v) { body.replaceChildren(h('p', { class: 'note' }, v.error === 'no such tournament' ? t('cup.gone') : t('cup.refused'))); return }
    title.textContent = v.title; audio.cup(v.code, v)
    const link = `${location.origin}/t/${v.code}`
    const copy: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: async () => {
      try { await navigator.clipboard.writeText(link); copy.textContent = t('lobby.copied') } catch { copyBox(t('lobby.copy.prompt'), link) }
    } }, t('cup.copy'))
    const seat = (name: string | null, won: boolean, bye = false) => h('span', { class: won ? 'seat won' : 'seat' }, name === null ? t(bye ? 'cup.bye' : 'cup.tbd') : nm(name))
    body.replaceChildren(h('div', { class: 'cup-in' },
      h('p', { class: 'note' }, t(`cup.status.${v.status}`, { n: v.players.length })),
      v.champion && h('p', { class: 'champion' }, t('cup.champion', { name: nm(v.champion) })),
      v.yourRoom && h('button', { type: 'button', class: 'primary', onclick: () => { window.clearInterval(timer); act.play(v.yourRoom!) } }, t('cup.play')),
      v.status === 'signup' && !v.entered && h('button', { type: 'button', class: 'primary', onclick: async () => show(await post('join')) }, t('cup.join')),
      v.status === 'signup' && v.host && h('button', { type: 'button', class: 'primary', disabled: v.players.length < 2, onclick: async () => show(await post('start')) }, t('cup.start')),
      v.status === 'signup' && h('ul', { class: 'entrants' }, v.players.map(p => h('li', null, nm(p)))),
      v.status === 'signup' && copy,
      v.rounds.length > 0 && h('div', { class: 'bracket', dir: 'ltr' }, v.rounds.map((duels, r) => h('div', { class: 'round' },
        h('h2', null, r === v.rounds.length - 1 ? t('cup.final') : t('cup.round', { n: r + 1 })),
        duels.map(d => h('div', { class: d.live ? 'duel live' : 'duel' }, seat(d.a, d.winner === 'a'), seat(d.b, d.winner === 'b', d.bye)))))),
    ))
  }
  const refresh = async () => {
    if (!body.isConnected && body.dataset.ready) return window.clearInterval(timer)
    body.dataset.ready = '1'
    try { show(await post('view')) } catch { /* the next try may get through */ }
  }
  const timer = window.setInterval(refresh, 4000)
  void refresh()
  return h('aside', { class: 'side cup', 'aria-label': t('cup.title') },
    h('header', { class: 'side-head' }, title, h('button', { type: 'button', class: 'quiet', onclick: () => { window.clearInterval(timer); act.back() } }, t('editor.back'))),
    body,
  )
}

/** Starts a tournament with this player as its host. Returns its code, or null if it could not be made. */
export async function createCup(name: string): Promise<string | null> {
  try {
    const r = (await (await fetch('/api/tournaments', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...auth(), name, title: t('cup.title.of', { name }) }) })).json()) as { code?: string }
    return r.code ?? null
  } catch { return null }
}
