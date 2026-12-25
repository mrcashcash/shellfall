import { missionsBlock } from './standing'
import { ranksMoved } from '../ranks'
import { LEVELS, stars } from '../../shared/campaign'
import type { Player } from '../../shared/types'
import { css, h } from '../dom'
import { nm, t, td } from '../i18n'
import type { Link } from '../net'
import { matchCanBeKept, matchShareButton, replayLinkButton } from '../replayPage'
import { portrait } from '../scene/portrait'
import { store } from '../store'
import { levelOf } from '../../shared/level'
import { MEDALS } from '../../shared/achievements'
import { art } from './art'
import { fetchMe, levelBar, type Me } from './profile'
import { rankBadge, rankName } from './rankBadge'
import { mapThumb } from './mapThumb'
import { changedVote, headline, justWon, rankLine, ratedView, sameTable, voteBar, winnersOf, xpOfMatch } from './results'
import './results.css'

/** the one question put to the server about a finished match, kept so that redrawing the screen (a vote, a chat line) neither asks again nor blanks the answer */
let asked: { key: string; me: Promise<Me | null> } | null = null
function meAfter(key: string): Promise<Me | null> {
  // the first time, the result is given a moment to land in the books
  if (asked?.key !== key) asked = { key, me: new Promise(done => setTimeout(() => { ranksMoved(); void fetchMe().then(done) }, 3000)) }
  return asked.me
}

/** The end of a match: a podium for the top three, then what every player did. */
export function overScreen(link: Link, leave: () => void, playLevel?: (level: number) => void): HTMLElement {
  const v = store.view!
  const level = v.config.campaign ?? null, earned = level !== null ? stars(v, store.you) : 0
  const ranked = [...v.players].sort((a, b) => b.score - a.score || b.kills - a.kills)
  // in a team match the sides are ranked by what their members scored together
  const sides = v.config.teams ? [0, 1].map(t => ({ t, score: v.players.filter(p => p.team === t).reduce((s, p) => s + p.score, 0) })).sort((a, b) => b.score - a.score) : null
  const team = (n: number) => t(n === 0 ? 'team.0' : 'team.1')
  const head = headline(v, store.you)
  const title = head.key === 'over.team.win' ? t(head.key, { team: team(head.args.team!) }) : head.key === 'over.win' ? t(head.key, { name: nm(head.args.name!) }) : t(head.key)
  // the winning tanks, drawn from the models the match used; a picture that will not draw is left out
  const shown = winnersOf(v).map(id => v.players.find(p => p.id === id)!).map(p => portrait(p.body, p.color, p.paint ?? 0)).filter(Boolean)
  const stat = (p: Player) => p.stats ?? { shots: 0, hits: 0, dmg: 0, best: 0, crates: 0 }
  const accuracy = (p: Player) => (stat(p).shots ? `${Math.round((stat(p).hits / stat(p).shots) * 100)}%` : t('over.noShots'))

  const face = (p: Player) => { const src = portrait(p.body, p.color, p.paint ?? 0); return src ? h('img', { class: 'face', src, alt: '', width: 288, height: 192 }) : null }
  // second, first, third: the winner stands in the middle and highest
  const steps = [ranked[1], ranked[0], ranked[2]].map((p, i) => p && h('li', { class: `step place${[2, 1, 3][i]}` + (p.id === store.you ? ' you' : '') },
    face(p),
    h('span', { class: 'who', dir: 'auto' }, p.name),
    h('strong', null, String(p.score)),
    h('div', { class: 'block', style: `--c:${css(p.color)}` }, String([2, 1, 3][i])),
  ))

  // one thing each player did better than anyone else
  const best = (pick: (p: Player) => number) => ranked.reduce((a, b) => (pick(b) > pick(a) ? b : a))
  const awards: [string, Player, string][] = []
  const hitter = best(p => stat(p).best), sharp = best(p => (stat(p).shots >= 3 ? stat(p).hits / stat(p).shots : 0)), hoarder = best(p => stat(p).crates)
  if (stat(hitter).best > 0) awards.push([t('award.hit'), hitter, t('award.hit.what', { n: stat(hitter).best })])
  if (stat(sharp).shots >= 3 && stat(sharp).hits > 0) awards.push([t('award.eye'), sharp, t('award.eye.what', { pct: accuracy(sharp) })])
  if (stat(hoarder).crates > 0) awards.push([t('award.crates'), hoarder, stat(hoarder).crates === 1 ? t('award.crates.one') : t('award.crates.many', { n: stat(hoarder).crates })])

  // what the match was worth: the server gives it, so the level shown is asked for once the result has had time to land
  const gain = xpOfMatch(v, store.you)
  const gained = gain > 0 ? h('div', { class: 'gain' }, h('strong', null, t('over.xp', { n: gain }))) : null
  // what it did to their rank: empty, and so not shown, until the server has said
  const ranking = ratedView(v) ? h('div', { class: 'gain rank-gain' }) : null
  // the day's missions, as they stand once this match has been counted
  const tasks = gained || ranking ? h('div', { class: 'gain missions-gain' }) : null
  if (gained || ranking) void meAfter(`${v.code}:${v.round}:${v.players.map(p => p.score).join(',')}`).then(me => {
    if (!me) return
    if (gained?.isConnected) {
      const up = levelOf(Math.max(0, me.xp - gain)).level < me.level
      gained.replaceChildren(h('strong', null, t('over.xp', { n: gain }) + (up ? `  ${t('over.levelUp', { n: me.level })}` : '')), levelBar(me))
    }
    if (tasks?.isConnected && me.missions) tasks.replaceChildren(h('strong', null, td('mission.title')), missionsBlock(me.missions))
    const line = ranking?.isConnected ? rankLine(me.last, me.standing, Date.now(), true) : null
    if (!ranking || !line || !me.standing) return
    const rank = me.standing.rank, name = rankName(rank), shot = me.shooting
    ranking.replaceChildren(
      rankBadge(rank, 'large'),
      h('div', { class: 'what' },
        h('strong', null, t(line.headline.key, { ...line.headline.args, name })),
        h('span', null, rank.placed ? `${name} · ${t('rank.points', { n: rank.points })}` : name),
        line.moved && h('span', { class: line.moved === 'up' ? 'promoted' : 'demoted' }, t(line.moved === 'up' ? 'rank.promoted' : 'rank.demoted', { name })),
        line.note && h('small', null, td(`over.rank.note.${line.note}`)),
        shot && shot.recentShots >= shot.needs && h('small', null, t('over.grade', { letter: shot.grade.letter, n: shot.grade.score }))))
  })
  // medals this match added, large; main sets them as the match ends, in the same turn this screen is made
  const medals = h('ul', { class: 'earned' })
  setTimeout(() => medals.replaceChildren(...justWon.ids.filter(id => MEDALS.some(k => k.id === id)).map(id =>
    h('li', null, h('img', { src: art('medal', id), alt: '', width: 84, height: 84 }), td(`medal.${id}.name`)))), 0)

  // an open game has no host and no map to choose: its results offer the next game at the same table instead of the votes
  const table = sameTable(v, store.you)
  const bar = table ? null : voteBar(v, store.you)
  const again = level !== null && playLevel
    ? h('div', { class: 'row' },
        earned > 0 && level < LEVELS.length - 1 && h('button', { type: 'button', class: 'primary big', onclick: () => playLevel(level + 1) }, t('over.next')),
        h('button', { type: 'button', class: earned > 0 && level < LEVELS.length - 1 ? 'quiet' : 'primary big', onclick: () => playLevel(level) }, t('over.retry')))
    // a club match is played once: the room takes no other
    : table || v.config.clubMatch ? null
    : store.isHost()
    ? h('button', { type: 'button', class: 'primary big', onclick: () => link.act({ a: 'rematch' }) }, bar?.leader ? td('over.again.on', { map: t(`map.${bar.leader}`) }) : t('over.again'))
    : h('p', { class: 'note waiting' }, t('over.hostCan'))

  // one slim strip above the buttons: who wants another match, and on which map. Each press sends the whole vote
  const vote = (what: Parameters<typeof changedVote>[1]) => link.act({ a: 'vote', ...changedVote(v.votes?.mine, what) })
  const votes = bar && h('div', { class: 'votes' },
    h('div', { class: 'want' },
      bar.canVote && h('button', { type: 'button', class: bar.again ? 'on' : '', 'aria-pressed': String(bar.again), onclick: () => vote('again') }, td('over.vote.in')),
      h('span', { class: 'note' }, td('over.vote.count', bar.count))),
    bar.maps && h('div', { class: 'maps', role: 'group', 'aria-label': td('over.vote.maps') }, bar.maps.map(k => {
      const src = mapThumb(k.id)
      return h('button', { type: 'button', class: k.mine ? 'on' : '', disabled: !bar.canVote, 'aria-pressed': String(k.mine), onclick: () => vote(k.id) },
        src && h('img', { src, alt: '', width: 64, height: 64 }), h('span', null, t(`map.${k.id}`)), k.votes > 0 && h('b', null, String(k.votes)))
    })))

  // staying is said once: the press sends it, and leaving is how it is taken back
  const stay = table && h('div', { class: 'votes table' },
    table.canVote && h('button', { type: 'button', class: table.staying ? 'on' : 'primary', 'aria-pressed': String(table.staying), onclick: () => link.act({ a: 'vote', again: true }) }, td('open.next')),
    h('span', { class: 'note' }, td('open.staying', table.count)),
    h('button', { type: 'button', class: 'quiet', onclick: leave }, td('open.leave')))

  // the banner and the buttons stay put; what happened in the match scrolls between them
  return h('section', { class: 'panel over' },
    h('div', { class: `banner ${head.mood}` },
      shown.length > 0 && h('div', { class: 'line-up' + (shown.length > 2 ? ' many' : '') }, shown.map(src => h('img', { src, alt: '', width: 288, height: 192 }))),
      h('h2', null, title),
      sides && h('p', { class: 'sides' }, sides.map(s => h('span', { class: `side side${s.t}` }, `${team(s.t)} ${s.score}`)))),
    h('div', { class: 'page' },
      h('ol', { class: 'podium' }, steps),
      medals,
      gained,
      ranking,
      tasks,
      level !== null && LEVELS[level] && h('p', { class: 'campaign' },
        h('strong', null, t('over.campaign.level', { n: level + 1, name: td(`level.${level}.name`) })),
        h('span', { class: 'stars', 'aria-label': t('stars.label', { n: earned }) }, '★'.repeat(earned) + '☆'.repeat(3 - earned)),
        h('span', { class: 'note' }, earned === 0 ? t('over.stars.0') : earned === 3 ? t('over.stars.3') : t('over.stars.more'))),
      awards.length > 0 && h('ul', { class: 'awards' }, awards.map(([name, p, what]) => h('li', null, h('span', null, name), h('strong', { dir: 'auto' }, p.name), h('small', null, what)))),
      h('table', { class: 'recap' },
        h('thead', null, h('tr', null, [t('over.col.player'), t('col.score'), t('col.kills'), t('col.damage'), t('over.col.target'), t('over.col.crates')].map(text => h('th', { scope: 'col' }, text)))),
        h('tbody', null, ranked.map(p => h('tr', { class: p.id === store.you ? 'me' : '' },
          h('th', { scope: 'row' }, h('span', { class: 'dot', style: `background:${css(p.color)}` }), h('bdi', null, p.name),
            sides && p.team !== undefined ? h('span', { class: `side side${p.team}` }, team(p.team)) : null),
          h('td', null, String(p.score)), h('td', null, String(p.kills)), h('td', null, String(stat(p).dmg)), h('td', null, accuracy(p)), h('td', null, String(stat(p).crates)),
        ))),
      ),
    ),
    votes, stay,
    h('footer', null,
      again,
      h('div', { class: 'more' },
        replayLinkButton(),
        // only someone who played may ask for the whole match to be kept
        store.me() && matchCanBeKept(v.config) && matchShareButton(v.code),
        !table && h('button', { type: 'button', class: 'link', onclick: leave }, t('leave.room'))),
    ),
  )
}
