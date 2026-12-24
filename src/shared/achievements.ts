import type { MatchView } from './match'

export interface Medal { id: string; name: string; how: string }

/** Things worth a medal. Each is decided from a finished match, or from campaign progress. */
export const MEDALS: Medal[] = [
  { id: 'first-win', name: 'First blood', how: 'Finish a match in first place.' },
  { id: 'sharpshooter', name: 'Sharpshooter', how: 'Land half your shots in a match of six shots or more.' },
  { id: 'heavy-hitter', name: 'Heavy hitter', how: 'Deal 60 damage with a single shot.' },
  { id: 'clean-sweep', name: 'Clean sweep', how: 'Knock out three tanks in one match.' },
  { id: 'crate-hunter', name: 'Crate hunter', how: 'Collect three crates in one match.' },
  { id: 'giant-killer', name: 'Giant killer', how: 'Win a match that has a sharp bot in it.' },
  { id: 'full-house', name: 'Full house', how: 'Win a match of six tanks or more.' },
  { id: 'king', name: 'King of the hill', how: 'Win a king of the hill match.' },
  { id: 'courier', name: 'Courier', how: 'Win a capture the crate match.' },
  { id: 'bare-hands', name: 'Bare hands', how: 'Win a bare knuckle match.' },
  { id: 'marksman', name: 'Marksman', how: 'Score 1,500 on the target range.' },
  { id: 'storm-rider', name: 'Storm rider', how: 'Win a match played in storms.' },
  { id: 'halfway', name: 'Halfway there', how: 'Win five campaign levels.' },
  { id: 'veteran', name: 'Veteran', how: 'Win all ten campaign levels.' },
]

/** The medals a finished match (and the campaign so far) is worth to one player. */
export function earned(v: Pick<MatchView, 'players' | 'config'>, you: string, campaign: number[] = []): string[] {
  const out: string[] = []
  const levels = campaign.filter(n => n > 0).length
  if (levels >= 5) out.push('halfway')
  if (levels >= 10) out.push('veteran')
  const me = v.players.find(p => p.id === you)
  if (!me) return out
  const mode = v.config.mode ?? 'classic', st = me.stats ?? { shots: 0, hits: 0, dmg: 0, best: 0, crates: 0 }
  const top = Math.max(...v.players.map(p => p.score)), won = me.score >= top && (v.players.length > 1 || mode === 'range')
  if (mode === 'range') {
    if (me.score >= 1500) out.push('marksman')
  } else if (won) {
    out.push('first-win')
    if (v.players.some(p => p.bot === 3)) out.push('giant-killer')
    if (v.players.length >= 6) out.push('full-house')
    if (mode === 'hill') out.push('king')
    if (mode === 'flag') out.push('courier')
    if (mode === 'bare') out.push('bare-hands')
    if (v.config.rules?.weather === 'storm') out.push('storm-rider')
  }
  if (st.shots >= 6 && st.hits / st.shots >= 0.5) out.push('sharpshooter')
  if (st.best >= 60) out.push('heavy-hitter')
  if (me.kills >= 3 && mode !== 'range') out.push('clean-sweep')
  if (st.crates >= 3) out.push('crate-hunter')
  return out
}
