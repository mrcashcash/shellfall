import { ACTIONS, type Action } from '../../shared/keymap'
import { colours } from '../colours'
import { h } from '../dom'
import { buzz, haptics } from '../haptics'
import { t, td } from '../i18n'
import { keys, nextKey } from '../input'
import './controls.css'

/** The list of controls in the help, with the keys as the player has them now. */
export function keysHelp(): HTMLElement {
  const dl = h('dl', null)
  const pair = (a: Action, b: Action) => `${keys.label(a)} / ${keys.label(b)}`
  const draw = () => {
    const rows: [string, string][] = [
      [pair('left', 'right'), t('help.what.1')], [pair('up', 'down'), t('help.what.2')], [pair('powerUp', 'powerDown'), t('help.what.3')],
      [t('help.key.4'), t('help.what.4')], [pair('prevShell', 'nextShell'), t('help.what.5')], [pair('driveBack', 'driveForward'), t('help.what.6')],
      [keys.label('fire'), t('help.what.7')], [keys.label('chat'), td('help.what.chat')],
      [t('help.key.8'), t('help.what.8')], [t('help.key.9'), t('help.what.9')], [t('help.key.10'), t('help.what.10')],
    ]
    dl.replaceChildren(...rows.flatMap(([k, what]) => [h('dt', null, k), h('dd', null, what)]))
  }
  window.addEventListener('shellfall:keys', draw)
  draw()
  return dl
}

/** A setting that is on or off, as a button that says which. */
function flip(label: string, on: () => boolean, set: (on: boolean) => void): HTMLElement {
  const text = () => t(on() ? 'help.shotcam.on' : 'help.shotcam.off')
  const b: HTMLButtonElement = h('button', {
    type: 'button', class: 'quiet', 'aria-pressed': String(on()),
    onclick: () => { set(!on()); b.textContent = text(); b.setAttribute('aria-pressed', String(on())) },
  }, text())
  return h('div', { class: 'setting' }, h('span', null, label), b)
}

/** Changing the keys: each action with its key and a button that waits for the next key pressed. */
function keyList(): HTMLElement {
  const list = h('div', { class: 'keylist' })
  const note = h('p', { class: 'small', role: 'status' })
  let asking: Action | null = null
  const stop = () => { if (asking) { asking = null; nextKey(null); draw() } }
  const ask = (a: Action) => {
    asking = a
    note.textContent = ''
    nextKey(code => {
      asking = null
      // Escape is the way out of asking, as it is of everything else
      if (code !== 'Escape') {
        const r = keys.set(a, code)
        note.textContent = r.ok ? '' : r.clash ? td('keys.clash', { action: td(`keys.action.${r.clash}`) }) : td('keys.refused')
      }
      draw()
    })
    draw()
  }
  // the rows are made once and only their words change: taking the pressed button out of the page would
  // blur it, and a blur is what gives up waiting
  const rows = ACTIONS.map(a => {
    const key = h('kbd', null, keys.label(a))
    // clicking anywhere else gives up waiting, so a key pressed later is not swallowed
    const button = h('button', { type: 'button', class: 'quiet', 'aria-label': td('keys.change.label', { action: td(`keys.action.${a}`) }), onclick: () => ask(a), onblur: () => { if (asking === a) stop() } }, td('keys.change'))
    list.append(h('div', { class: 'keyrow' }, h('span', null, td(`keys.action.${a}`)), key, button))
    return { a, key, button }
  })
  function draw(): void {
    for (const r of rows) { r.key.textContent = keys.label(r.a); r.button.textContent = asking === r.a ? td('keys.press') : td('keys.change') }
  }
  window.addEventListener('shellfall:keys', draw)
  draw()
  return h('details', { class: 'keys' }, h('summary', null, td('keys.title')), list, note,
    h('button', { type: 'button', class: 'quiet', onclick: () => { stop(); note.textContent = ''; keys.reset() } }, td('keys.reset')))
}

/** The controls and accessibility part of the settings, to sit under the rest. */
export function controlSettings(): HTMLElement[] {
  return [
    // tanks and pictures are painted once, so the page starts again to repaint them
    flip(td('help.cb'), colours.friendly, on => { colours.set(on); location.reload() }),
    h('p', { class: 'small' }, td('help.cb.note')),
    flip(td('help.buzz'), haptics.on, on => { haptics.set(on); if (on) buzz('hit') }),
    h('p', { class: 'small' }, td('help.buzz.note')),
    keyList(),
    h('p', { class: 'small' }, td('help.pad')),
  ]
}
