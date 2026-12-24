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
