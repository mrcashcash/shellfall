import { h } from '../dom'
import { t } from '../i18n'

/** Shows a box over everything else. Escape and a click outside it both count as closing it. */
export function open(label: string, body: (close: () => void) => (Node | string)[], closed: () => void): void {
  let done = false
  const close = () => {
    if (done) return
    done = true
    box.close()
    box.remove()
    closed()
  }
  const box: HTMLDialogElement = h('dialog', {
    class: 'box', 'aria-label': label,
    oncancel: (e: Event) => { e.preventDefault(); close() },
    onclick: (e: Event) => { if (e.target === box) close() },
  })
  box.append(h('div', { class: 'box-in' }, ...body(close)))
  document.body.append(box)
  box.showModal()
}

/**
 * Asks before something that can not be taken back. The answer is false unless the player chooses `ok`.
 * The safe button comes first, so it is the one a stray Enter presses.
 */
export function confirmBox(text: string, ok: string, opts: { cancel?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise(resolve => {
    let yes = false
    open(text, close => [
      h('p', null, text),
      h('div', { class: 'box-row' },
        h('button', { type: 'button', class: 'quiet', onclick: close }, opts.cancel ?? t('dialog.cancel')),
        h('button', { type: 'button', class: opts.danger ? 'danger' : 'primary', onclick: () => { yes = true; close() } }, ok)),
    ], () => resolve(yes))
  })
}

/** Shows a link to copy by hand, for a browser that would not let the page copy it. */
export function copyBox(label: string, text: string): void {
  const field = h('input', { readOnly: true, value: text, dir: 'ltr', 'aria-label': label, onfocus: () => field.select() })
  open(label, close => {
    const copy: HTMLButtonElement = h('button', { type: 'button', class: 'primary', onclick: async () => {
      field.select()
      try { await navigator.clipboard.writeText(text) } catch { document.execCommand('copy') }
      copy.textContent = t('lobby.copied')
    } }, t('dialog.copy'))
    return [
      h('p', null, label),
      field,
      h('div', { class: 'box-row' }, h('button', { type: 'button', class: 'quiet', onclick: close }, t('help.close')), copy),
    ]
  }, () => {})
}
