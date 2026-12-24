import { PALETTE } from '../../shared/match'
import { CLUB_MAX, NAME_MAX, TAG_MAX, cleanTag, clubs, errorOf, formProblem, mayRemove, type ClubFull, type ClubJoin, type ClubMember, type ClubMine, type ClubRow } from '../clubs'
import { css, h } from '../dom'
import { nm, serverText, td } from '../i18n'
import { myId } from '../net'
import { confirmBox } from './dialog'
import { clubTag } from './rankBadge'
import './club.css'

/** Where the club screen opens: the list, the form for a new club, or one club. */
export type ClubView = { at: 'find' } | { at: 'new' } | { at: 'club'; id: string }

/** Why something did not work, in words: the server's own reason, or that it could not be reached. */
const why = (error: string): string => (error === 'unreachable' || error === 'refused' ? td(`club.err.${error}`) : serverText(error))
const JOINS: readonly ClubJoin[] = ['open', 'request']

/** Two or more choices of which one is on, drawn like the tabs of the record books. */
function choice<T extends string>(label: string, all: readonly T[], now: T, text: (v: T) => string, pick: (v: T) => void): HTMLElement {
  const row = h('div', { class: 'tools', role: 'group', 'aria-label': label }, all.map(v => {
    const b: HTMLButtonElement = h('button', { type: 'button', class: v === now ? 'on' : '', 'aria-pressed': String(v === now), onclick: () => {
      for (const el of row.children) { el.classList.toggle('on', el === b); el.setAttribute('aria-pressed', String(el === b)) }
      pick(v)
    } }, text(v))
    return b
  }))
  return row
}

/** The palette as round buttons: `now` is the one ringed. */
function swatches(now: number, pick: (colour: number) => void): HTMLElement {
  const row = h('div', { class: 'swatches', role: 'group', 'aria-label': td('club.colour') }, PALETTE.map((c, i) => {
    const b: HTMLButtonElement = h('button', { type: 'button', class: 'swatch' + (i === now ? ' on' : ''), style: `background:${css(c)}`, 'aria-label': td('club.colour.n', { n: i + 1 }), 'aria-pressed': String(i === now), onclick: () => {
      for (const el of row.children) { el.classList.toggle('on', el === b); el.setAttribute('aria-pressed', String(el === b)) }
      pick(i)
    } })
    return b
  }))
  return row
}

/**
 * Clubs: finding one, starting one, and one club's page. `mine` is the id of the club this player is in, as the profile
 * knew it when the screen was opened; the screen keeps it right as the player joins, starts or leaves.
 */
export function clubScreen(start: ClubView, mine: string | null, act: { back(): void }): HTMLElement {
  let my = mine, me = '', turn = 0
  const title = h('h1', null, td('club.title'))
  const body = h('div', { class: 'profile-body', role: 'status' })
  const tabs = h('div', { class: 'tools' })
  /** a line under whatever is shown, for how the last press went */
  const said = h('p', { class: 'note', role: 'status' })
  const say = (text: string, bad = false) => { said.textContent = text; said.classList.toggle('problem', bad) }

  function go(view: ClubView): void {
    turn++
    say('')
    // someone else's club is looked at from the list, so no tab is lit for it
    const lit = view.at === 'club' ? (view.id === my ? 'club' : '') : view.at
    const tab = (at: 'find' | 'new' | 'club', label: string, to: ClubView) => h('button', { type: 'button', class: at === lit ? 'on' : '', 'aria-pressed': String(at === lit), onclick: () => go(to) }, label)
    tabs.replaceChildren(tab('find', td('club.find'), { at: 'find' }), my ? tab('club', td('club.mine'), { at: 'club', id: my }) : tab('new', td('club.new'), { at: 'new' }))
    if (view.at === 'find') find()
    else if (view.at === 'new') create()
    else void show(view.id)
  }

  /** Joins, or asks to: a club that takes anyone is opened at once, a request is said to be on its way. */
  async function join(c: ClubRow, btn: HTMLButtonElement): Promise<void> {
    btn.disabled = true
    const got = await clubs.join(c.id)
    if ('error' in got) { btn.disabled = false; say(why(got.error), true); return }
    if (got.state === 'member') { my = c.id; go({ at: 'club', id: c.id }); return }
    btn.textContent = td('club.asked')
    say(td('club.asked.note', { name: nm(c.name) }))
  }
  const joinButton = (c: ClubRow): HTMLButtonElement | null => {
    if (my) return null
    if (c.members >= CLUB_MAX) return h('button', { type: 'button', class: 'quiet', disabled: true }, td('club.full'))
    const b: HTMLButtonElement = h('button', { type: 'button', class: 'primary', onclick: () => void join(c, b) }, td(c.join === 'open' ? 'club.join' : 'club.ask'))
    return b
  }

  function find(): void {
    const list = h('div', null)
    const box: HTMLInputElement = h('input', { type: 'search', maxLength: NAME_MAX, placeholder: td('club.search.hint'), 'aria-label': td('club.search'), autocomplete: 'off', enterKeyHint: 'search' })
    async function load(): Promise<void> {
      const asked = ++turn, q = box.value.trim()
      list.replaceChildren(h('p', { class: 'note' }, td('club.loading')))
      const got = await clubs.list(q)
      if (asked !== turn) return
      if ('error' in got) { list.replaceChildren(h('p', { class: 'note problem' }, td('club.list.failed')), h('button', { type: 'button', class: 'quiet', onclick: () => void load() }, td('club.retry'))); return }
      const rows = Array.isArray(got.clubs) ? got.clubs : []
      if (!rows.length) { list.replaceChildren(h('p', { class: 'note' }, td(q ? 'club.list.noMatch' : my ? 'club.list.none.mine' : 'club.list.none'))); return }
      list.replaceChildren(h('ul', { class: 'met' }, rows.map(c => h('li', null,
        clubTag(c.tag, c.colour), h('bdi', null, nm(c.name)),
        h('small', null, td('club.members', { n: c.members, max: CLUB_MAX })), h('small', null, td('club.points', { n: c.points })),
        h('span', { class: 'acts' }, h('button', { type: 'button', class: 'quiet', 'aria-label': td('club.view.label', { name: nm(c.name) }), onclick: () => go({ at: 'club', id: c.id }) }, td('club.view')), joinButton(c))))))
    }
    body.replaceChildren(
      h('form', { class: 'search', role: 'search', onsubmit: (e: Event) => { e.preventDefault(); void load() } }, box, h('button', { type: 'submit', class: 'quiet' }, td('club.search'))),
      h('p', { class: 'note' }, td(my ? 'club.find.note.mine' : 'club.find.note')),
      list)
    void load()
  }

  function create(): void {
    let colour = 0, rule: ClubJoin = 'open'
    const name: HTMLInputElement = h('input', { id: 'club-name', type: 'text', maxLength: NAME_MAX, autocomplete: 'off', required: true })
    const tag: HTMLInputElement = h('input', { id: 'club-tag', type: 'text', maxLength: TAG_MAX, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, required: true, dir: 'ltr', oninput: () => { tag.value = cleanTag(tag.value) } })
    const problem = h('p', { class: 'note problem', role: 'alert' })
    const send: HTMLButtonElement = h('button', { type: 'submit', class: 'primary' }, td('club.new.send'))
    body.replaceChildren(h('form', { class: 'club-form', onsubmit: async (e: Event) => {
      e.preventDefault()
      const bad = formProblem(name.value, tag.value)
      if (bad) { problem.textContent = td(bad); return }
      send.disabled = true
      problem.textContent = ''
      const got = await clubs.create({ name: name.value.trim(), tag: tag.value, colour, join: rule })
      send.disabled = false
      if ('error' in got) { problem.textContent = why(got.error); return }
      my = got.club.id
      go({ at: 'club', id: got.club.id })
    } },
      h('div', { class: 'field' }, h('label', { for: 'club-name' }, td('club.new.name')), name, h('small', null, td('club.new.name.note'))),
      h('div', { class: 'field' }, h('label', { for: 'club-tag' }, td('club.new.tag')), tag, h('small', null, td('club.new.tag.note'))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, td('club.colour')), swatches(colour, c => { colour = c })),
      h('div', { class: 'field' }, h('span', { class: 'label' }, td('club.rule')), choice(td('club.rule'), JOINS, rule, v => td(`club.rule.${v}`), v => { rule = v }), h('small', null, td('club.rule.note'))),
      problem, send))
  }

  /** One press on a club's page: do it, say what went wrong if anything did, and draw the page again as it now stands. */
  async function press(id: string, what: Promise<unknown>): Promise<void> {
    const bad = errorOf(await what)
    await show(id)
    say(bad ? why(bad) : '', !!bad)
  }

  async function show(id: string): Promise<void> {
    const asked = ++turn
    body.replaceChildren(h('p', { class: 'note' }, td('club.loading')))
    // who is looking is needed too, so that their own line gets no buttons
    const [got, seen] = await Promise.all([clubs.get(id), my === id ? clubs.mine(id) : null, me ? null : myId().then(mine => { me = mine })])
    if (asked !== turn) return
    if ('error' in got) {
      // the club the profile named may have gone since: no longer mine, and the way on is the list
      if (my === id && got.error !== 'unreachable') my = null
      body.replaceChildren(h('p', { class: 'note problem' }, got.error === 'unreachable' ? td('club.err.unreachable') : td('club.gone')),
        h('div', { class: 'acts' }, got.error === 'unreachable' && h('button', { type: 'button', class: 'quiet', onclick: () => void show(id) }, td('club.retry')),
          h('button', { type: 'button', class: 'quiet', onclick: () => go({ at: 'find' }) }, td('club.find'))))
      return
    }
    const view: ClubMine | null = seen && !('error' in seen) ? seen : null
    body.replaceChildren(...page(got.club, view).filter((el): el is HTMLElement => !!el))
  }

  function page(c: ClubFull, view: ClubMine | null): (HTMLElement | false | null)[] {
    const role = view?.role ?? null, people = Array.isArray(c.members) ? c.members : []
    const row: ClubRow = { ...c, members: people.length }
    const stat = (label: string, value: string) => h('li', null, h('strong', null, value), h('span', null, label))
    const member = (m: ClubMember) => h('li', { class: m.id === me ? 'you' : '' },
      h('bdi', null, nm(m.name)), h('small', null, td(`club.role.${m.role}`)), h('small', null, m.placed ? td('club.points', { n: m.points }) : td('club.unplaced')),
      role && m.id !== me && h('span', { class: 'acts' },
        role === 'owner' && m.role === 'member' && h('button', { type: 'button', class: 'quiet', onclick: () => void press(c.id, clubs.role(c.id, m.id, 'officer')) }, td('club.promote')),
        role === 'owner' && m.role === 'officer' && h('button', { type: 'button', class: 'quiet', onclick: () => void press(c.id, clubs.role(c.id, m.id, 'member')) }, td('club.demote')),
        mayRemove(role, m.role) && h('button', { type: 'button', class: 'link', onclick: async () => { if (await confirmBox(td('club.remove.confirm', { name: nm(m.name) }), td('club.remove'), { danger: true })) void press(c.id, clubs.kick(c.id, m.id)) } }, td('club.remove'))))
    const openRoom: HTMLButtonElement = h('button', { type: 'button', class: 'primary', onclick: async () => {
      openRoom.disabled = true
      const got = await clubs.room(c.id)
      openRoom.disabled = false
      if ('error' in got) { say(why(got.error), true); return }
      // into the room the way an invitation link goes in; only a code shaped like one is followed
      if (typeof got.code === 'string' && /^[A-Z]{5}$/.test(got.code)) location.assign(`/r/${got.code}`)
      else say(td('club.err.refused'), true)
    } }, td('club.room'))
    const leave = h('button', { type: 'button', class: 'danger', onclick: async () => {
      const text = people.length <= 1 ? 'club.leave.last' : role === 'owner' ? 'club.leave.owner' : 'club.leave.confirm'
      if (!(await confirmBox(td(text, { name: nm(c.name) }), td('club.leave'), { danger: true }))) return
      const got = await clubs.leave(c.id)
      if ('error' in got) { say(why(got.error), true); return }
      my = null
      go({ at: 'find' })
      say(td('club.left', { name: nm(c.name) }))
    } }, td('club.leave'))
    const join = !role && joinButton(row)
    return [
      h('div', { class: 'club-head' }, clubTag(c.tag, c.colour), h('strong', null, nm(c.name))),
      h('ul', { class: 'stats' }, stat(td('club.stat.points'), String(c.points)), stat(td('club.stat.members'), `${people.length} / ${CLUB_MAX}`), stat(td('club.rule'), td(`club.rule.${c.join === 'request' ? 'request' : 'open'}`))),
      h('p', { class: 'note' }, td('club.points.note')),
      role ? h('div', { class: 'acts' }, openRoom, leave) : join ? h('div', { class: 'acts' }, join) : my && my !== c.id ? h('p', { class: 'note' }, td('club.other')) : null,
      role && h('p', { class: 'note' }, td('club.room.note')),
      !!view && role !== 'member' && h('h2', null, td('club.requests')),
      !!view && role !== 'member' && (view.requests?.length
        ? h('ul', { class: 'met' }, view.requests.map(r => h('li', null, h('bdi', null, nm(r.name)), h('span', { class: 'acts' },
            h('button', { type: 'button', class: 'primary', onclick: () => void press(c.id, clubs.answer(c.id, r.id, true)) }, td('club.accept')),
            h('button', { type: 'button', class: 'quiet', onclick: () => void press(c.id, clubs.answer(c.id, r.id, false)) }, td('club.decline'))))))
        : h('p', { class: 'note' }, td(c.join === 'request' ? 'club.requests.none' : 'club.requests.open'))),
      h('h2', null, td('club.members.title')),
      people.length ? h('ul', { class: 'met' }, people.map(member)) : h('p', { class: 'note' }, td('club.members.none')),
      role === 'owner' && h('h2', null, td('club.settings')),
      role === 'owner' && h('div', { class: 'field' }, h('span', { class: 'label' }, td('club.rule')), choice(td('club.rule'), JOINS, c.join === 'request' ? 'request' : 'open', v => td(`club.rule.${v}`), v => void press(c.id, clubs.settings(c.id, { join: v })))),
      role === 'owner' && h('div', { class: 'field' }, h('span', { class: 'label' }, td('club.colour')), swatches(c.colour, colour => void press(c.id, clubs.settings(c.id, { colour })))),
    ]
  }

  go(start)
  return h('aside', { class: 'side profile club', 'aria-label': td('club.title') },
    h('header', { class: 'side-head' }, title, h('button', { type: 'button', class: 'quiet', onclick: () => act.back() }, td('editor.back'))),
    tabs, body, said)
}
