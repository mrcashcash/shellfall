import type { MissionView } from '../../shared/missions'
import { noteRank } from '../looks'
import { confirmBox } from './dialog'
import { MEDALS } from '../../shared/achievements'
import { MAX_LEVEL, levelShare } from '../../shared/level'
import { deltaText, historyRows, whenText, type StoredMatch } from '../../shared/history'
import { account } from '../account'
import { h } from '../dom'
import { has, nm, t, td } from '../i18n'
import { LOOKS, type LookKind, lookName, lookRule, readCounters, unlocked } from '../looks'
import { auth } from '../net'
import { medalsWon } from '../progress'
import { art } from './art'
import type { ProfileRank } from '../../shared/rated'
import { missionsBlock, rankBlock, shootingBlock, type ShootingView } from './standing'
import type { MyClub } from '../clubs'
import { clubScreen, type ClubView } from './club'
import { clubTag } from './rankBadge'
import './profile.css'

/** What the server keeps about the one asking. */
export interface Me {
  id: string; name: string; rating: number | null; played: number; won: number; rank: number | null
  xp: number; level: number; into: number; need: number
  met: { id: string; name: string; games: number; last: number }[]
  matches?: StoredMatch[]
  /** absent for someone the record books have no page for yet */
  standing?: ProfileRank
  peak?: number
  /** the newest change to their rank points, and why it was smaller than usual if it was */
  last?: { at: number; points: number; delta: number; note: string; moved: string } | null
  shooting?: ShootingView
  /** today's missions and how far along they are */
  missions?: MissionView
  /** the club they are in, when they are in one */
  club?: MyClub
}

interface Friends { account: boolean; friends: { id: string; name: string; /** the room they are waiting in, when it can be joined */ room?: string }[]; asked: { id: string; name: string }[]; asking: { id: string; name: string }[]; canAdd: string[] }

/** Asks the server who this player is to it: level, record and the people they have played with. Null when it cannot be reached. */
export async function fetchMe(): Promise<Me | null> {
  try {
    const res = await fetch('/api/me', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(auth()) })
    const me = res.ok ? ((await res.json()) as Me) : null
    // a rank reached opens looks on this device
    if (me?.standing) noteRank(me.standing.rank.tier, me.standing.rank.placed)
    return me
  } catch { return null }
}

/** The level as a number in a ring, with a bar under it for how far along the level is. */
export function levelBar(me: Pick<Me, 'xp' | 'level' | 'into' | 'need'>): HTMLElement {
  const share = levelShare(me.xp)
  return h('div', { class: 'level' },
    h('strong', { class: 'badge' }, String(me.level)),
    h('div', { class: 'bar-wrap' },
      h('span', null, t('profile.level', { n: me.level })),
      h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(share) }, h('i', { style: `width:${share}%` })),
      h('small', null, me.level >= MAX_LEVEL ? t('profile.top') : t('profile.xp', { into: me.into, need: me.need }))))
}

/** The first look still locked, of any kind, and what opens it. Null when everything is open. */
function nextLook(): string | null {
  const c = readCounters()
  for (const kind of ['paint', 'top', 'gear'] as LookKind[]) {
    const i = unlocked(c, LOOKS[kind]).indexOf(false)
    if (i >= 0) return t('profile.next', { name: lookName(kind, i), rule: lookRule(kind, i) })
  }
  return null
}

/** The player's own page: level, record, medals, and the people they have played with. */
export function profileScreen(act: { back(): void; invite(): void }): HTMLElement {
  const who = account(), got = medalsWon()
  const body = h('div', { class: 'profile-body', role: 'status' }, t('profile.loading'))
  void fetchMe().then(me => {
    if (!me) { body.replaceChildren(h('p', { class: 'note' }, t('profile.failed'))); return }
    const stat = (label: string, value: string) => h('li', null, h('strong', null, value), h('span', null, label))
    // friends are for accounts: the lists, and who among the people played with can be asked
    const friends = h('div', { class: 'friends' })
    const canAdd = new Set<string>()
    const metList = h('div', null)
    const drawMet = () => metList.replaceChildren(me.met.length
      ? h('ul', { class: 'met' }, me.met.map(m => h('li', null, h('bdi', null, nm(m.name)), h('small', null, t('profile.met.games', { n: m.games })),
          canAdd.has(m.id) && h('button', { type: 'button', class: 'quiet', onclick: () => void ask({ add: m.id }) }, t('profile.friends.add')),
          h('button', { type: 'button', class: 'quiet', onclick: () => act.invite() }, t('profile.invite')))))
      : h('p', { class: 'note' }, t('profile.met.none')))
    async function ask(change: { add?: string; remove?: string } = {}): Promise<void> {
      if (!who) return
      let got: Friends | null = null
      try {
        const res = await fetch('/api/friends', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...auth(), ...change }) })
        got = res.ok ? ((await res.json()) as Friends) : null
      } catch { got = null }
      if (!got) return
      canAdd.clear()
      for (const id of got.canAdd) canAdd.add(id)
      const row = (f: { id: string; name: string }, ...tail: (Node | string | false)[]) => h('li', null, h('bdi', null, nm(f.name)), ...tail)
      friends.replaceChildren(h('h2', null, t('profile.friends')),
        got.friends.length + got.asking.length + got.asked.length === 0 ? h('p', { class: 'note' }, t('profile.friends.none')) : h('ul', { class: 'met' },
          got.asking.map(f => h('li', null, h('bdi', null, t('profile.friends.asking', { name: nm(f.name) })), h('button', { type: 'button', class: 'primary', onclick: () => void ask({ add: f.id }) }, t('profile.friends.accept')))),
          got.friends.map(f => row(f,
            !!f.room && /^[A-Z]{5}$/.test(f.room) && h('button', { type: 'button', class: 'primary', onclick: () => location.assign(`/r/${f.room}`) }, td('profile.friends.join')),
            h('button', { type: 'button', class: 'quiet', onclick: () => act.invite() }, t('profile.invite')),
            h('button', { type: 'button', class: 'link', onclick: async () => { if (await confirmBox(t('profile.friends.remove.confirm', { name: f.name }), t('profile.friends.remove'), { danger: true })) void ask({ remove: f.id }) } }, t('profile.friends.remove')))),
          got.asked.map(f => row(f, h('small', null, t('profile.friends.asked')), h('button', { type: 'button', class: 'link', onclick: () => void ask({ remove: f.id }) }, t('profile.friends.remove'))))))
      drawMet()
    }
    drawMet()
    void ask()
    // the club screen takes this page's place, and coming back draws the page afresh: the club may have changed meanwhile
    const openClub = (view: ClubView): void => {
      const club = clubScreen(view, me.club?.id ?? null, { back: () => club.replaceWith(profileScreen(act)) })
      root.replaceWith(club)
    }
    body.replaceChildren(
      levelBar(me),
      h('ul', { class: 'stats' },
        stat(t('profile.played'), String(me.played)), stat(t('profile.won'), String(me.won)), stat(t('profile.winRate'), me.played ? `${Math.round((me.won / me.played) * 100)}%` : '–')),
      h('h2', null, t('rank.title')),
      me.standing ? rankBlock(me.standing, me.rank, me.peak ?? 0) : h('p', { class: 'note' }, t('rank.placement.why', { n: 5 })),
      h('h2', null, td('club.title')),
      clubBlock(me.club, openClub),
      ...(me.missions ? [h('h2', null, td('mission.title')), missionsBlock(me.missions), h('p', { class: 'note' }, td('mission.note'))] : []),
      h('h2', null, t('shoot.title')),
      me.shooting ? shootingBlock(me.shooting) : h('p', { class: 'note' }, t('shoot.none')),
      h('p', { class: 'note' }, nextLook() ?? t('profile.allOpen')),
      h('h2', null, t('home.medals', { won: got.filter(id => MEDALS.some(k => k.id === id)).length, total: MEDALS.length })),
      medalGrid(got),
      h('h2', null, t('profile.history')),
      historyList(me),
      friends,
      h('h2', null, t('profile.met')),
      metList,
    )
  })
  const root = h('aside', { class: 'side profile', 'aria-label': t('home.profile.title') },
    h('header', { class: 'side-head' }, h('h1', null, t('home.profile.title')), h('button', { type: 'button', class: 'quiet', onclick: () => act.back() }, t('editor.back'))),
    h('p', { class: 'note' }, who ? t('profile.account', { name: who.username }) : t('profile.guest')),
    body,
  )
  return root
}

/** The player's club on their own page: which it is and the way into it, or the two ways to get one. */
function clubBlock(club: MyClub | undefined, open: (view: ClubView) => void): HTMLElement {
  if (!club) {
    return h('div', { class: 'club-line' },
      h('button', { type: 'button', class: 'quiet', onclick: () => open({ at: 'find' }) }, td('club.find')),
      h('button', { type: 'button', class: 'quiet', onclick: () => open({ at: 'new' }) }, td('club.new')))
  }
  return h('div', { class: 'club-line' },
    clubTag(String(club.tag), club.colour), h('bdi', null, nm(String(club.name))), h('small', null, td(`club.role.${club.role}`)),
    h('button', { type: 'button', class: 'primary', onclick: () => open({ at: 'club', id: club.id }) }, td('club.open')))
}

/** The last matches this player finished: how each went, on what, against whom, and how long ago. */
function historyList(me: Me): HTMLElement {
  const rows = historyRows(me.matches ?? [], me.id), now = Date.now()
  if (!rows.length) return h('p', { class: 'note' }, t('profile.history.none'))
  return h('ul', { class: 'history' }, rows.map(r => {
    const ago = whenText(r.at, now), change = deltaText(r.delta)
    return h('li', { class: r.won ? 'won' : '' },
      h('strong', { class: 'place' }, r.won ? t('profile.history.won') : t('profile.history.place', { place: r.place, of: r.of })),
      h('div', { class: 'what' },
        h('span', null, `${has(`mode.${r.mode}.name`) ? td(`mode.${r.mode}.name`) : r.mode}, ${has(`map.${r.map}`) ? td(`map.${r.map}`) : t('profile.history.custom')}`, r.ranked && h('em', null, t('profile.history.ranked'))),
        h('small', null, r.others.length ? t('profile.history.vs', { names: r.others.map(nm).join(', ') }) : t('profile.history.solo'))),
      h('div', { class: 'tail' }, h('span', null, t('profile.history.pts', { n: r.score })),
        // a rated match says what it did to the rank
        change ? h('b', { class: 'delta' + ((r.delta ?? 0) > 0 ? ' up' : ''), title: td('profile.history.delta', { n: change }) }, change) : null,
        r.replay && h('a', { class: 'watch', href: `/replay/${r.replay}` }, td('profile.history.watch')),
        h('small', null, t(`when.${ago.unit}`, { n: ago.n }))))
  }))
}

/** Every medal as a struck medal: the ones won in colour, the rest dim, each with how it is won. */
export function medalGrid(got: readonly string[]): HTMLElement {
  return h('ul', { class: 'medal-grid' }, MEDALS.map(k => h('li', { class: got.includes(k.id) ? 'won' : '' },
    h('img', { src: art('medal', k.id), alt: '', width: 96, height: 96, loading: 'lazy', decoding: 'async', draggable: false }),
    h('strong', null, td(`medal.${k.id}.name`)), h('span', null, td(`medal.${k.id}.how`)))))
}
