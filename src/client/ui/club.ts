import { whenText } from '../../shared/history'
import { PALETTE } from '../../shared/match'
import { BOARD_EVERY_MS, CLUB_MAX, INVITES_MAX, NAME_MAX, POST_MAX, TAG_MAX, WAR_SIZES, bestOf, cleanChallenges, cleanPosts, cleanRecent, cleanTag, cleanWars, clubs, errorOf, formProblem, goalOf, invitable, mayRemove, mayUnpost, myFriends, postFits, recordOf, warAt, type ClubChallenge, type ClubChallenges, type ClubFull, type ClubJoin, type ClubMember, type ClubMine, type ClubPost, type ClubRole, type ClubRow, type Person } from '../clubs'
import { css, h } from '../dom'
import { has, lang, nm, serverText, td } from '../i18n'
import { myId } from '../net'
import { confirmBox } from './dialog'
import { fetchMe } from './profile'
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
  /** my friends and the people I played with, asked for once: the invite list is drawn from them on every redraw */
  let known: { friends: Person[]; met: unknown } | null = null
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
  async function press(id: string, what: Promise<unknown>, good = ''): Promise<void> {
    const bad = errorOf(await what)
    await show(id)
    say(bad ? why(bad) : good, !!bad)
  }

  async function show(id: string): Promise<void> {
    const asked = ++turn
    body.replaceChildren(h('p', { class: 'note' }, td('club.loading')))
    // who is looking is needed too, so that their own line gets no buttons
    // of my own club its challenges too; of another, my role in mine, which says whether I may challenge it
    const [got, seen, waiting, own] = await Promise.all([clubs.get(id), my === id ? clubs.mine(id) : null, my === id ? clubs.challenges(id) : null, my && my !== id ? clubs.mine(my) : null, me ? null : myId().then(mine => { me = mine })])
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
    const rival = !!own && !('error' in own) && own.role !== 'member'
    body.replaceChildren(...page(got.club, view, waiting && !('error' in waiting) ? cleanChallenges(waiting) : null, rival).filter((el): el is HTMLElement => !!el))
  }

  /** A day and time as this player's own clock and language write it. */
  const dayTime = (at: number): string => new Date(at).toLocaleString(lang(), { dateStyle: 'medium', timeStyle: 'short' })

  /** Into a room by its code, the way an invitation link goes in; only a code shaped like one is followed. */
  function enter(got: { code: string } | { error: string }): void {
    if ('error' in got) say(why(got.error), true)
    else if (typeof got.code === 'string' && /^[A-Z]{5}$/.test(got.code)) location.assign(`/r/${got.code}`)
    else say(td('club.err.refused'), true)
  }

  /**
   * Club matches. For a member, first what waits: challenges received, with an answer for the owner and officers, those
   * sent, and the matches agreed, each with the way into its room. Then, for anyone, the matches the club has played.
   */
  function wars(c: ClubFull, role: ClubRole | null, mine: ClubChallenges | null): HTMLElement {
    const played = cleanWars(c.matches), now = Date.now(), lead = !!role && role !== 'member'
    const ago = (at: number) => { const w = whenText(at, now); return td(`when.${w.unit}`, { n: w.n }) }
    const line = (ch: ClubChallenge, ...acts: (HTMLElement | false)[]) => h('li', null, clubTag(ch.against.tag, ch.against.colour), h('bdi', null, nm(ch.against.name)),
      h('small', null, td('club.war.aside', { n: ch.size })), h('small', null, ch.at === null ? td('club.war.anytime') : dayTime(ch.at)), h('span', { class: 'acts' }, acts))
    const part = (title: string, list: ClubChallenge[], acts: (ch: ClubChallenge) => (HTMLElement | false)[]) => list.length > 0 && [h('h3', null, title), h('ul', { class: 'met' }, list.map(ch => line(ch, ...acts(ch))))]
    const room = (ch: ClubChallenge): HTMLButtonElement => {
      const b: HTMLButtonElement = h('button', { type: 'button', class: 'primary', onclick: async () => { b.disabled = true; const got = await clubs.war(c.id, ch.id); b.disabled = false; enter(got) } }, td('club.war.room'))
      return b
    }
    const none = !!mine && !mine.incoming.length && !mine.outgoing.length && !mine.agreed.length
    return h('div', { class: 'club-wars' },
      h('h2', null, td('club.war.title')),
      role && !mine && h('p', { class: 'note problem' }, td('club.war.failed')),
      mine && part(td('club.war.agreed'), mine.agreed, ch => [room(ch),
        lead && h('button', { type: 'button', class: 'link', 'aria-label': td('club.war.calloff.label', { name: nm(ch.against.name) }), onclick: () => void press(c.id, clubs.withdraw(c.id, ch.id)) }, td('club.war.calloff'))]),
      mine && part(td('club.war.incoming'), mine.incoming, ch => [
        lead && h('button', { type: 'button', class: 'primary', 'aria-label': td('club.war.accept.label', { name: nm(ch.against.name) }), onclick: () => void press(c.id, clubs.answerChallenge(c.id, ch.id, true), td('club.war.accepted', { name: nm(ch.against.name) })) }, td('club.accept')),
        lead && h('button', { type: 'button', class: 'quiet', 'aria-label': td('club.war.decline.label', { name: nm(ch.against.name) }), onclick: () => void press(c.id, clubs.answerChallenge(c.id, ch.id, false)) }, td('club.decline'))]),
      mine && part(td('club.war.outgoing'), mine.outgoing, ch => [
        lead && h('button', { type: 'button', class: 'link', 'aria-label': td('club.war.withdraw.label', { name: nm(ch.against.name) }), onclick: () => void press(c.id, clubs.withdraw(c.id, ch.id)) }, td('club.invite.withdraw'))]),
      none && h('p', { class: 'note' }, td(lead ? 'club.war.none.lead' : 'club.war.none')),
      lead && h('div', { class: 'acts' }, h('button', { type: 'button', class: 'quiet', onclick: () => go({ at: 'find' }) }, td('club.war.find'))),
      (played.length > 0 || !role) && h('h3', null, td('club.war.played')),
      played.length ? h('ul', { class: 'met' }, played.map(m => h('li', { class: m.won === true ? 'won' : m.won === false ? 'lost' : '' },
        m.against.tag && clubTag(m.against.tag, m.against.colour), h('bdi', null, m.against.name ? nm(m.against.name) : td('club.war.gone')),
        h('strong', null, td(m.won === null ? 'club.war.draw' : m.won ? 'club.war.won' : 'club.war.lost')), h('small', null, ago(m.at)))))
        : !role && h('p', { class: 'note' }, td('club.war.played.none')))
  }

  /** For the owner and officers of my club, on another club's page: ask it for a match, so many a side, at a time if one is meant. */
  function challenging(c: ClubFull): HTMLElement {
    const drawn = turn, from = my
    let size = WAR_SIZES[0]
    const when: HTMLInputElement = h('input', { id: 'war-when', type: 'datetime-local' })
    const problem = h('p', { class: 'note problem', role: 'alert' })
    const send: HTMLButtonElement = h('button', { type: 'submit', class: 'primary' }, td('club.war.send'))
    const form: HTMLFormElement = h('form', { class: 'club-form', onsubmit: async (e: Event) => {
      e.preventDefault()
      const at = warAt(when.value, Date.now())
      if (at === undefined) { problem.textContent = td('club.war.badTime'); return }
      if (!from) return
      send.disabled = true
      problem.textContent = ''
      const got = await clubs.challenge(from, c.id, size, at)
      if (drawn !== turn) return
      send.disabled = false
      if ('error' in got) { problem.textContent = why(got.error); return }
      form.replaceWith(h('p', { class: 'note' }, td('club.war.sent', { name: nm(c.name) })))
    } },
      h('div', { class: 'field' }, h('span', { class: 'label' }, td('club.war.size')), choice(td('club.war.size'), WAR_SIZES.map(String), String(size), v => td('club.war.aside', { n: v }), v => { size = Number(v) })),
      h('div', { class: 'field' }, h('label', { for: 'war-when' }, td('club.war.when')), when, h('small', null, td('club.war.when.note'))),
      problem, send)
    const open: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', 'aria-label': td('club.war.challenge.label', { name: nm(c.name) }), onclick: () => open.replaceWith(form) }, td('club.war.challenge'))
    return h('div', { class: 'club-wars' }, open)
  }

  /** The week's goal: how far the members have got together, what reaching it pays, and that it is done once it is. */
  function goal(c: ClubFull): HTMLElement | null {
    const g = goalOf(c.goal)
    if (!g) return null
    const count = td('club.goal.count', { n: g.done, target: g.target })
    return h('div', { class: g.met ? 'club-goal done' : 'club-goal' },
      h('div', { class: 'goal-line' }, h('strong', null, td('club.goal')), h('span', null, count), g.met && h('b', null, td('club.goal.done'))),
      h('div', { class: 'bar', role: 'progressbar', 'aria-label': count, 'aria-valuemin': '0', 'aria-valuemax': String(g.target), 'aria-valuenow': String(g.done) }, h('i', { style: `width:${Math.round(g.share * 100)}%` })),
      h('p', { class: 'note' }, td(g.met ? 'club.goal.paid' : 'club.goal.pays', { xp: g.reward })))
  }

  /**
   * The club's message board, for its members: the posts, and a box to write one. It asks again every so often while this
   * page is the one shown, and stops for good once the page is drawn anew or the screen is gone.
   */
  function board(id: string, role: ClubRole): HTMLElement {
    const drawn = turn
    let loaded = false
    const list = h('div', { class: 'posts' }, h('p', { class: 'note' }, td('club.loading')))
    const count = h('small', { class: 'count' }, `0 / ${POST_MAX}`)
    const send: HTMLButtonElement = h('button', { type: 'submit', class: 'primary', disabled: true }, td('club.board.send'))
    const box: HTMLInputElement = h('input', { type: 'text', maxLength: POST_MAX, autocomplete: 'off', enterKeyHint: 'send', dir: 'auto', placeholder: td('club.board.write'), 'aria-label': td('club.board.write'), oninput: () => typed() })
    const typed = (): void => { count.textContent = `${box.value.length} / ${POST_MAX}`; send.disabled = !postFits(box.value) }
    const post = (p: ClubPost) => {
      const ago = whenText(p.at, Date.now())
      return h('li', { class: p.mine ? 'you' : '' },
        h('div', { class: 'post-head' }, h('bdi', null, nm(p.by)), p.role && h('small', null, td(`club.role.${p.role}`)), h('small', null, td(`when.${ago.unit}`, { n: ago.n })),
          mayUnpost(role, p.mine) && h('button', { type: 'button', class: 'link', 'aria-label': td('club.board.delete.label', { name: nm(p.by) }), onclick: async () => {
            if (!(await confirmBox(td('club.board.delete.confirm'), td('club.board.delete'), { danger: true }))) return
            const bad = errorOf(await clubs.unpost(id, p.id))
            if (drawn !== turn) return
            say(bad ? why(bad) : '', !!bad)
            void load()
          } }, td('club.board.delete'))),
        h('p', { dir: 'auto' }, p.text))
    }
    async function load(): Promise<void> {
      const got = await clubs.board(id)
      if (drawn !== turn) return
      // a refresh that did not get through leaves the posts already shown where they are
      if ('error' in got) { if (!loaded) list.replaceChildren(h('p', { class: 'note problem' }, td('club.board.failed'))); return }
      loaded = true
      const posts = cleanPosts(got.posts)
      list.replaceChildren(posts.length ? h('ul', null, posts.map(post)) : h('p', { class: 'note' }, td('club.board.none')))
    }
    const timer = window.setInterval(() => {
      if (drawn !== turn || !wrap.isConnected) { window.clearInterval(timer); return }
      // nobody is reading a tab that is not shown
      if (!document.hidden) void load()
    }, BOARD_EVERY_MS)
    const wrap = h('div', { class: 'club-board' },
      h('h2', null, td('club.board')),
      h('form', { onsubmit: async (e: Event) => {
        e.preventDefault()
        if (!postFits(box.value)) return
        send.disabled = true
        const bad = errorOf(await clubs.post(id, box.value.trim()))
        if (drawn !== turn) return
        say(bad ? why(bad) : '', !!bad)
        if (!bad) box.value = ''
        typed()
        if (!bad) void load()
      } }, box, send, count),
      list)
    void load()
    return wrap
  }

  /**
   * For the owner and officers: who is invited and still to answer, each with a way to take it back, then my friends and
   * the people I played with, each with a way to invite them. Someone already in a club is refused by the server.
   */
  function inviting(c: ClubFull, view: ClubMine): HTMLElement {
    const drawn = turn, waiting = Array.isArray(view.invites) ? view.invites : [], full = waiting.length >= INVITES_MAX
    const list = h('div', null, h('p', { class: 'note' }, td('club.loading')))
    const draw = (): void => {
      if (!known) return
      const who = invitable(known.friends, known.met, [...(Array.isArray(c.members) ? c.members : []), ...waiting].map(p => p.id))
      list.replaceChildren(who.length
        ? h('ul', { class: 'met' }, who.map(p => h('li', null, h('bdi', null, nm(p.name)), h('span', { class: 'acts' },
            h('button', { type: 'button', class: 'quiet', disabled: full, 'aria-label': td('club.invite.label', { name: nm(p.name) }), onclick: () => void press(c.id, clubs.invite(c.id, p.id), td('club.invite.sent', { name: nm(p.name) })) }, td('club.invite'))))))
        : h('p', { class: 'note' }, td('club.invite.none')))
    }
    if (known) draw()
    else void Promise.all([myFriends(), fetchMe()]).then(([friends, mine]) => {
      // a profile that did not answer is asked again at the next redraw
      if (mine) known = { friends, met: mine.met }
      if (drawn !== turn) return
      if (known) draw()
      else list.replaceChildren(h('p', { class: 'note problem' }, td('club.invite.failed')))
    })
    return h('div', { class: 'club-invite' },
      h('h2', null, td('club.invite.title')),
      h('p', { class: 'note' }, td(full ? 'club.invites.full' : 'club.invite.note', { max: INVITES_MAX })),
      waiting.length > 0 && h('h3', null, td('club.invites', { n: waiting.length, max: INVITES_MAX })),
      waiting.length > 0 && h('ul', { class: 'met' }, waiting.map(p => h('li', null, h('bdi', null, nm(p.name)), h('span', { class: 'acts' },
        h('button', { type: 'button', class: 'link', 'aria-label': td('club.invite.withdraw.label', { name: nm(p.name) }), onclick: () => void press(c.id, clubs.uninvite(c.id, p.id)) }, td('club.invite.withdraw')))))),
      list)
  }

  /** What anyone may see of how the club is doing: its latest counted matches, members marked, and the week's best shot. */
  function lately(c: ClubFull): HTMLElement {
    const matches = cleanRecent(c.recent), best = bestOf(c.best), now = Date.now()
    const mode = (m: string) => (has(`mode.${m}.name`) ? td(`mode.${m}.name`) : m)
    const ago = (at: number) => { const w = whenText(at, now); return td(`when.${w.unit}`, { n: w.n }) }
    return h('div', { class: 'club-lately' },
      h('h2', null, td('club.best')),
      best ? h('p', { class: 'best' }, h('bdi', null, nm(best.name)), h('strong', null, td('club.best.dmg', { n: best.dmg })), best.at > 0 && h('small', null, ago(best.at)))
        : h('p', { class: 'note' }, td('club.best.none')),
      h('h2', null, td('club.recent')),
      matches.length ? h('ul', { class: 'recent' }, matches.map(m => h('li', null,
        h('div', { class: 'recent-head' }, h('strong', null, mode(m.mode)), h('small', null, ago(m.at))),
        h('ol', null, m.players.map(p => h('li', { class: p.member ? 'in' : '', title: p.member ? td('club.recent.member') : '' }, h('span', null, `${p.place}.`), h('bdi', null, nm(p.name))))))))
        : h('p', { class: 'note' }, td('club.recent.none')),
      matches.length > 0 && h('p', { class: 'note' }, td('club.recent.note')))
  }

  function page(c: ClubFull, view: ClubMine | null, sent: ClubChallenges | null, rival: boolean): (HTMLElement | false | null)[] {
    const record = recordOf(c)
    const role = view?.role ?? null, people = Array.isArray(c.members) ? c.members : [], here = new Set(Array.isArray(view?.online) ? view.online : [])
    const row: ClubRow = { ...c, members: people.length }
    const stat = (label: string, value: string) => h('li', null, h('strong', null, value), h('span', null, label))
    const member = (m: ClubMember) => h('li', { class: m.id === me ? 'you' : '' },
      here.has(m.id) && h('i', { class: 'online', role: 'img', title: td('club.online'), 'aria-label': td('club.online') }),
      h('bdi', null, nm(m.name)), h('small', null, td(`club.role.${m.role}`)), h('small', null, m.placed ? td('club.points', { n: m.points }) : td('club.unplaced')),
      role && m.id !== me && h('span', { class: 'acts' },
        role === 'owner' && m.role === 'member' && h('button', { type: 'button', class: 'quiet', onclick: () => void press(c.id, clubs.role(c.id, m.id, 'officer')) }, td('club.promote')),
        role === 'owner' && m.role === 'officer' && h('button', { type: 'button', class: 'quiet', onclick: () => void press(c.id, clubs.role(c.id, m.id, 'member')) }, td('club.demote')),
        mayRemove(role, m.role) && h('button', { type: 'button', class: 'link', onclick: async () => { if (await confirmBox(td('club.remove.confirm', { name: nm(m.name) }), td('club.remove'), { danger: true })) void press(c.id, clubs.kick(c.id, m.id)) } }, td('club.remove'))))
    const openRoom: HTMLButtonElement = h('button', { type: 'button', class: 'primary', onclick: async () => {
      openRoom.disabled = true
      const got = await clubs.room(c.id)
      openRoom.disabled = false
      enter(got)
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
      h('div', { class: 'club-head' }, clubTag(c.tag, c.colour), h('strong', null, nm(c.name)), h('small', null, td('club.war.record', { won: record.wins, lost: record.losses }))),
      h('ul', { class: 'stats' }, stat(td('club.stat.points'), String(c.points)), stat(td('club.stat.members'), `${people.length} / ${CLUB_MAX}`), stat(td('club.rule'), td(`club.rule.${c.join === 'request' ? 'request' : 'open'}`))),
      h('p', { class: 'note' }, td('club.points.note')),
      goal(c),
      role ? h('div', { class: 'acts' }, openRoom, leave) : join ? h('div', { class: 'acts' }, join) : my && my !== c.id ? h('p', { class: 'note' }, td('club.other')) : null,
      role && h('p', { class: 'note' }, td('club.room.note')),
      rival && challenging(c),
      role && board(c.id, role),
      wars(c, role, sent),
      !!view && role !== 'member' && h('h2', null, td('club.requests')),
      !!view && role !== 'member' && (view.requests?.length
        ? h('ul', { class: 'met' }, view.requests.map(r => h('li', null, h('bdi', null, nm(r.name)), h('span', { class: 'acts' },
            h('button', { type: 'button', class: 'primary', onclick: () => void press(c.id, clubs.answer(c.id, r.id, true)) }, td('club.accept')),
            h('button', { type: 'button', class: 'quiet', onclick: () => void press(c.id, clubs.answer(c.id, r.id, false)) }, td('club.decline'))))))
        : h('p', { class: 'note' }, td(c.join === 'request' ? 'club.requests.none' : 'club.requests.open'))),
      !!view && role !== 'member' && inviting(c, view),
      h('h2', null, td('club.members.title')),
      people.length ? h('ul', { class: 'met' }, people.map(member)) : h('p', { class: 'note' }, td('club.members.none')),
      lately(c),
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
