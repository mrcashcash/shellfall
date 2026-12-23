import { TEAM_NAMES } from '../../shared/match'
import type { Player } from '../../shared/types'
import { css, h } from '../dom'
import type { Link } from '../net'
import { store } from '../store'

/** The end of a match: a podium for the top three, then what every player did. */
export function overScreen(link: Link, leave: () => void): HTMLElement {
  const v = store.view!
  const ranked = [...v.players].sort((a, b) => b.score - a.score || b.kills - a.kills)
  const top = ranked[0]
  const tie = ranked.length > 1 && ranked[1].score === top.score
  // in a team match the sides are ranked by what their members scored together
  const sides = v.config.teams ? [0, 1].map(t => ({ t, score: v.players.filter(p => p.team === t).reduce((s, p) => s + p.score, 0) })).sort((a, b) => b.score - a.score) : null
  const title = sides ? (sides[0].score === sides[1].score ? 'The sides finish level' : `The ${TEAM_NAMES[sides[0].t]} win`) : tie ? 'A tie at the top' : `${top.name} wins`
  const stat = (p: Player) => p.stats ?? { shots: 0, hits: 0, dmg: 0, best: 0, crates: 0 }
  const accuracy = (p: Player) => (stat(p).shots ? `${Math.round((stat(p).hits / stat(p).shots) * 100)}%` : 'no shots')

  // second, first, third: the winner stands in the middle and highest
  const steps = [ranked[1], ranked[0], ranked[2]].map((p, i) => p && h('li', { class: `step place${[2, 1, 3][i]}` + (p.id === store.you ? ' you' : '') },
    h('span', { class: 'who' }, p.name),
    h('strong', null, String(p.score)),
    h('div', { class: 'block', style: `background:${css(p.color)}` }, String([2, 1, 3][i])),
  ))

  // one thing each player did better than anyone else
  const best = (pick: (p: Player) => number) => ranked.reduce((a, b) => (pick(b) > pick(a) ? b : a))
  const awards: [string, Player, string][] = []
  const hitter = best(p => stat(p).best), sharp = best(p => (stat(p).shots >= 3 ? stat(p).hits / stat(p).shots : 0)), hoarder = best(p => stat(p).crates)
  if (stat(hitter).best > 0) awards.push(['Hardest hit', hitter, `${stat(hitter).best} damage in one shot`])
  if (stat(sharp).shots >= 3 && stat(sharp).hits > 0) awards.push(['Sharpest eye', sharp, `${accuracy(sharp)} of shots on target`])
  if (stat(hoarder).crates > 0) awards.push(['Crate hunter', hoarder, `${stat(hoarder).crates} ${stat(hoarder).crates === 1 ? 'crate' : 'crates'}`])

  return h('section', { class: 'panel over' },
    h('h2', null, title),
    sides && h('p', { class: 'note' }, sides.map(s => `${TEAM_NAMES[s.t]} ${s.score}`).join(', ')),
    h('ol', { class: 'podium' }, steps),
    awards.length > 0 && h('ul', { class: 'awards' }, awards.map(([name, p, what]) => h('li', null, h('span', null, name), h('strong', null, p.name), h('small', null, what)))),
    h('table', { class: 'recap' },
      h('thead', null, h('tr', null, ['Player', 'Score', 'Kills', 'Damage', 'On target', 'Crates'].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', null, ranked.map(p => h('tr', { class: p.id === store.you ? 'me' : '' },
        h('th', { scope: 'row' }, h('span', { class: 'dot', style: `background:${css(p.color)}` }), p.name,
          sides && p.team !== undefined ? h('span', { class: `side side${p.team}` }, TEAM_NAMES[p.team]) : null),
        h('td', null, String(p.score)), h('td', null, String(p.kills)), h('td', null, String(stat(p).dmg)), h('td', null, accuracy(p)), h('td', null, String(stat(p).crates)),
      ))),
    ),
    store.isHost()
      ? h('button', { type: 'button', class: 'primary big', onclick: () => link.act({ a: 'rematch' }) }, 'Play again')
      : h('p', { class: 'note' }, 'The host can start another match.'),
    h('button', { type: 'button', class: 'link', onclick: leave }, 'Leave room'),
  )
}
