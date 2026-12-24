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
import { fetchMe, levelBar } from './profile'
import { rankBadge, rankName } from './rankBadge'
import { headline, justWon, rankLine, ratedView, winnersOf, xpOfMatch } from './results'
import './results.css'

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
  if (gained || ranking) setTimeout(() => void fetchMe().then(me => {
    if (!me) return
    if (gained?.isConnected) {
      const up = levelOf(Math.max(0, me.xp - gain)).level < me.level
      gained.replaceChildren(h('strong', null, t('over.xp', { n: gain }) + (up ? `  ${t('over.levelUp', { n: me.level })}` : '')), levelBar(me))
    }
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
  }), 3000)
  // medals this match added, large; main sets them as the match ends, in the same turn this screen is made
  const medals = h('ul', { class: 'earned' })
  setTimeout(() => medals.replaceChildren(...justWon.ids.filter(id => MEDALS.some(k => k.id === id)).map(id =>
    h('li', null, h('img', { src: art('medal', id), alt: '', width: 84, height: 84 }), td(`medal.${id}.name`)))), 0)

  const again = level !== null && playLevel
    ? h('div', { class: 'row' },
        earned > 0 && level < LEVELS.length - 1 && h('button', { type: 'button', class: 'primary big', onclick: () => playLevel(level + 1) }, t('over.next')),
        h('button', { type: 'button', class: earned > 0 && level < LEVELS.length - 1 ? 'quiet' : 'primary big', onclick: () => playLevel(level) }, t('over.retry')))
    : store.isHost()
    ? h('button', { type: 'button', class: 'primary big', onclick: () => link.act({ a: 'rematch' }) }, t('over.again'))
    : h('p', { class: 'note waiting' }, t('over.hostCan'))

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
    h('footer', null,
      again,
      h('div', { class: 'more' },
        replayLinkButton(),
        // only someone who played may ask for the whole match to be kept
        store.me() && matchCanBeKept(v.config) && matchShareButton(v.code),
        h('button', { type: 'button', class: 'link', onclick: leave }, t('leave.room'))),
    ),
  )
}
