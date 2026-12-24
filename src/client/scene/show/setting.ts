const KEY = 'shellfall.shotcam'

/** Whether the camera may choose how each shot is filmed, and slow down for hits. On until the player turns it off; kept on this device. */
export const shotCam = {
  on: (): boolean => localStorage.getItem(KEY) !== 'off',
  set(on: boolean): void { localStorage.setItem(KEY, on ? 'on' : 'off') },
}

let grainOn: boolean | null = null
/** The film look on the finished picture: a breath of grain and darker corners. On until the player turns it off; kept on this device. */
export const grain = {
  on: (): boolean => grainOn ??= localStorage.getItem('shellfall.grain') !== 'off',
  set(on: boolean): void { grainOn = on; localStorage.setItem('shellfall.grain', on ? 'on' : 'off') },
}
