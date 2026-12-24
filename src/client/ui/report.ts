import { h } from '../dom'
import { t } from '../i18n'
import type { Link } from '../net'
import { store } from '../store'
import { open } from './dialog'

/** A box to report another person in the room to the people who run the game. The room sends its recent chat along. */
export function reportBox(link: Link): void {
  const others = (store.view?.players ?? []).filter(p => !p.bot && p.id !== store.you)
  open(t('report.title'), close => {
    const shut = h('button', { type: 'button', class: 'quiet', onclick: close }, t('dialog.cancel'))
    if (others.length === 0) return [h('h2', null, t('report.title')), h('p', { class: 'note' }, t('report.none')), h('div', { class: 'box-row' }, shut)]
    const who: HTMLSelectElement = h('select', { required: true }, others.map(p => h('option', { value: p.id }, p.name)))
    const reason: HTMLInputElement = h('input', { maxLength: 200, required: true, autocomplete: 'off' })
    const said = h('p', { class: 'note', role: 'status' })
    const form: HTMLElement = h('form', { class: 'box-form', onsubmit: (e: Event) => {
      e.preventDefault()
      if (!link.send({ t: 'report', target: who.value, reason: reason.value.trim() })) return
      form.replaceChildren(h('h2', null, t('report.title')), h('p', { class: 'note', role: 'status' }, t('report.sent')), h('div', { class: 'box-row' }, shut))
    } }, h('h2', null, t('report.title')), h('p', { class: 'note' }, t('report.note')),
      h('label', { class: 'field' }, t('report.who'), who), h('label', { class: 'field' }, t('report.reason'), reason), said,
      h('div', { class: 'box-row' }, shut, h('button', { type: 'submit', class: 'primary' }, t('report.send'))))
    return [form]
  }, () => {})
}
