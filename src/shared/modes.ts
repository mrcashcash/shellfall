export const MODES = ['classic', 'hill', 'flag', 'bare', 'range'] as const
export type Mode = (typeof MODES)[number]

export const MODE_NAMES: Record<Mode, string> = {
  classic: 'Classic',
  hill: 'King of the hill',
  flag: 'Capture the crate',
  bare: 'Bare knuckle',
  range: 'Target range',
}

export const MODE_DESC: Record<Mode, string> = {
  classic: 'Knock out rivals to score. The last tank or team standing wins the round.',
  hill: 'Start your turn on the marked hill to score. Every tank gets fuel to reach it.',
  flag: 'Pick up the gold crate and carry it back to your starting spot to score. Taking a hit makes you drop it.',
  bare: 'Fight with the same starting kit each round. There is no shop between rounds.',
  range: 'Clear five targets on your own in ten shots or fewer. Unused shots earn extra points if you clear every target.',
}
