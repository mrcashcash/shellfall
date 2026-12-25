/** How much of a turn is left, as a share of its bar from 0 to 100. */
export function turnShare(left: number, total: number): number {
  if (!(total > 0)) return 0
  return Math.max(0, Math.min(100, (left * 100) / total))
}

/** How a hull reading is coloured: fine above half of this tank's own hull, a warning down to a quarter, low under that. */
export function vitalTone(hp: number, max: number): 'ok' | 'warn' | 'low' {
  const share = max > 0 ? hp / max : 0
  return share > 0.5 ? 'ok' : share > 0.25 ? 'warn' : 'low'
}

/** The line under the trigger: the shell, the barrel angle and the power about to be fired. */
export function solutionText(shell: string, elevation: number, power: number): string {
  return `${shell}  ${Math.round(elevation)}°  ${Math.round(power)}`
}

/** A sum of money as it is written everywhere: whole dollars, thousands apart, and a loss with its sign before the dollar. */
export function moneyText(amount: number): string {
  const n = Math.round(Number.isFinite(amount) ? amount : 0)
  return `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US')}`
}

/**
 * Whether a direct hit paid its gunner the bonus, so that the words for it are shown only when it did: the rules pay
 * nothing for a shell landed on a dummy, on the gunner's own tank, or in a team match on a tank of their own side.
 */
export function directPaid(tank: { id: string; decoy?: string }, by: string, players: readonly { id: string; team?: number }[], teams: boolean): boolean {
  if (tank.decoy || tank.id === by) return false
  const shooter = players.find(p => p.id === by), struck = players.find(p => p.id === tank.id)
  if (!shooter) return false
  return !(teams && struck && shooter.team !== undefined && shooter.team === struck.team)
}
