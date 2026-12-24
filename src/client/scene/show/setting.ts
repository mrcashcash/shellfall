const KEY = 'shellfall.shotcam'

/** Whether the camera may choose how each shot is filmed, and slow down for hits. On until the player turns it off; kept on this device. */
export const shotCam = {
  on: (): boolean => localStorage.getItem(KEY) !== 'off',
  set(on: boolean): void { localStorage.setItem(KEY, on ? 'on' : 'off') },
}
