import { h } from '../dom'
import type { Link } from '../net'

export interface Chat { el: HTMLElement; add(name: string, text: string, mine: boolean): void; setLink(l: Link | null): void }

export function createChat(): Chat {
  let link: Link | null = null
  let unread = 0
  const log = h('div', { class: 'log', 'aria-live': 'polite' })
  const input = h('input', { maxLength: 200, placeholder: 'Say something', 'aria-label': 'Chat message', autocomplete: 'off' })
  const badge = h('span', { class: 'badge', hidden: true })
  const quick = h('div', { class: 'quick' }, ['Nice shot', 'Ouch', 'So close', 'Good game'].map(text =>
    h('button', { type: 'button', class: 'quiet', onclick: () => link?.send({ t: 'chat', text }) }, text)))
  const box = h('div', { class: 'chatbox', hidden: true }, log, quick, h('form', {
    onsubmit: (e: Event) => {
      e.preventDefault()
      const text = input.value.trim()
      if (text) link?.send({ t: 'chat', text })
      input.value = ''
    },
  }, input, h('button', { type: 'submit', class: 'quiet' }, 'Send')))
  const toggle = h('button', {
    type: 'button', class: 'quiet chat-toggle', 'aria-expanded': 'false',
    onclick: () => {
      box.hidden = !box.hidden
      toggle.setAttribute('aria-expanded', String(!box.hidden))
      unread = 0
      badge.hidden = true
      if (!box.hidden) { input.focus(); log.scrollTop = log.scrollHeight }
    },
  }, 'Chat', badge)
  return {
    el: h('div', { class: 'chat' }, box, toggle),
    setLink: l => { link = l; if (!l) { log.replaceChildren(); box.hidden = true } },
    add(name, text, mine) {
      log.append(h('p', { class: mine ? 'mine' : '' }, h('b', null, name), ' ', text))
      while (log.childElementCount > 60) log.firstElementChild!.remove()
      log.scrollTop = log.scrollHeight
      if (box.hidden && !mine) { unread++; badge.textContent = String(unread); badge.hidden = false }
    },
  }
}
