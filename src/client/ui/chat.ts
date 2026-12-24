import { keys } from '../input'
import { css, h } from '../dom'
import { t } from '../i18n'
import type { Link } from '../net'
import { reportBox } from './report'
import { rankBadge } from './rankBadge'
import { rankIds } from './rankIds'
import { ranksFor } from '../ranks'
import { EMOTES, EMOTE_GAP_MS, type EmoteId } from '../../shared/protocol'
import { chatKey, sameSpeaker, type ChatMark } from '../../shared/chat'
import './chat.css'

/** One line as the room sent it. `from` is empty for a line from the people who run the game. */
export interface ChatLine { from: string; name: string; text: string; mine: boolean; team?: boolean; color?: number }
export interface Chat { el: HTMLElement; add(line: ChatLine): void; setLink(l: Link | null): void; /** shows the team-only switch while I am on a team */ setTeams(on: boolean): void }

const BUBBLE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9.5L5.6 17.3a.6.6 0 0 1-1-.5V14H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/></svg>'

export function createChat(): Chat {
  let link: Link | null = null
  let unread = 0
  let last: ChatMark | null = null
  const empty = h('p', { class: 'empty' }, t('chat.empty'))
  // a rank may come in after the line it belongs to: the name keeps a slot for the badge, filled once it is known
  const showRanks = (): void => {
    const slots = [...log.querySelectorAll<HTMLElement>('.rank-slot:empty')]
    const ranks = ranksFor(rankIds(slots.map(s => ({ id: s.dataset.id ?? '' }))), showRanks)
    for (const slot of slots) { const rank = ranks[slot.dataset.id ?? '']; if (rank) slot.append(rankBadge(rank, 'small')) }
  }
  const log = h('div', { class: 'log', 'aria-live': 'polite' }, empty)
  const input: HTMLInputElement = h('input', { type: 'text', maxLength: 200, placeholder: t('chat.placeholder'), 'aria-label': t('chat.label'), autocomplete: 'off', enterKeyHint: 'send' })
  const badge = h('span', { class: 'badge', hidden: true })
  // the server lets one emote through every EMOTE_GAP_MS, so the emotes rest for that long after a press
  const emotes: HTMLButtonElement[] = (Object.keys(EMOTES) as EmoteId[]).map(id => h('button', {
    type: 'button', class: 'quiet emote', title: t(`emote.${id}`), 'aria-label': t('chat.emote.label', { name: t(`emote.${id}`) }),
    onclick: () => {
      if (!link?.send({ t: 'emote', emote: id })) return
      for (const b of emotes) b.disabled = true
      setTimeout(() => { for (const b of emotes) b.disabled = false }, EMOTE_GAP_MS)
    },
  }, EMOTES[id]))
  // set phrases and emotes share one row that slides sideways, so the window stays short
  const say = h('div', { class: 'say', role: 'group', 'aria-label': t('chat.emotes') },
    [t('chat.quick.1'), t('chat.quick.2'), t('chat.quick.3'), t('chat.quick.4')].map(text => h('button', { type: 'button', class: 'quiet', onclick: () => link?.send({ t: 'chat', text }) }, text)),
    h('span', { class: 'gap' }), emotes)
  const teamOnly: HTMLInputElement = h('input', { type: 'checkbox' })
  const teamRow = h('label', { class: 'team-only', hidden: true }, teamOnly, t('chat.teamOnly'))
  const send: HTMLButtonElement = h('button', { type: 'submit', disabled: true }, t('chat.send'))
  input.addEventListener('input', () => { send.disabled = !input.value.trim() })
  // the key that opens the chat is the player's to choose, so the words that name it follow the choice
  const hint = h('small', null, t('chat.hint', { key: keys.label('chat') })), chatKbd = h('kbd', null, keys.label('chat'))
  window.addEventListener('shellfall:keys', () => { hint.textContent = t('chat.hint', { key: keys.label('chat') }); chatKbd.textContent = keys.label('chat') })
  const box = h('div', { class: 'chatbox', hidden: true, role: 'dialog', 'aria-label': t('chat.title') },
    h('header', null, h('strong', null, t('chat.title')), hint,
      h('button', { type: 'button', 'aria-label': t('chat.close'), title: t('chat.close'), onclick: () => show(false) }, '×')),
    log, say,
    h('form', {
      onsubmit: (e: Event) => {
        e.preventDefault()
        const text = input.value.trim()
        if (text) link?.send({ t: 'chat', text, ...(teamOnly.checked && !teamRow.hidden ? { team: true } : {}) })
        input.value = ''
        send.disabled = true
        input.focus()
      },
    }, teamRow, input, send),
    h('button', { type: 'button', class: 'link report-open', onclick: () => { if (link) reportBox(link) } }, t('report.open')))
  const icon = h('span', { class: 'icon' })
  icon.innerHTML = BUBBLE
  const toggle: HTMLButtonElement = h('button', { type: 'button', class: 'chat-toggle', 'aria-expanded': 'false', 'aria-label': t('chat.toggle.label'), onclick: () => show(true) },
    icon.firstElementChild!, t('chat.toggle'), chatKbd, badge)
  const el = h('div', { class: 'chat' }, box, toggle)

  function show(open: boolean): void {
    if (box.hidden === !open) return
    box.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
    if (open) {
      unread = 0
      badge.hidden = true
      toggle.classList.remove('fresh')
      log.scrollTop = log.scrollHeight
      input.focus()
    } else toggle.focus()
  }
  // T opens the chat from anywhere but a text box; Escape shuts it. Neither reaches the game's own keys.
  window.addEventListener('keydown', e => {
    if (el.hidden || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
    const at = e.target as HTMLElement | null
    const typing = !!at && (at.tagName === 'INPUT' || at.tagName === 'TEXTAREA' || at.tagName === 'SELECT' || at.isContentEditable)
    // another window on top (a dialog) keeps its own Escape
    if (document.querySelector('dialog[open]')) return
    // the chat key is whichever one the player has chosen
    const what = chatKey(e.key === 'Escape' ? 'Escape' : keys.isChat(e) ? 't' : '', { open: !box.hidden, typing })
    if (!what) return
    e.preventDefault()
    e.stopPropagation()
    show(what === 'open')
  }, true)

  return {
    el,
    setLink: l => { link = l; if (!l) { log.replaceChildren(empty); last = null; unread = 0; badge.hidden = true; toggle.classList.remove('fresh'); show(false) } },
    setTeams: on => { teamRow.hidden = !on; if (!on) teamOnly.checked = false },
    add(line) {
      empty.remove()
      const staff = line.from === '', side = line.mine ? ' mine' : '', mark: ChatMark = { from: line.from, at: Date.now(), team: line.team }
      // a run of lines from one person sits under a single name
      if (!sameSpeaker(last, mark)) log.append(h('div', { class: 'who' + side + (staff ? ' staff' : '') },
        line.color !== undefined && !staff ? h('i', { style: `background:${css(line.color)}` }) : null,
        // names and lines are whatever people typed: each keeps its own direction
        // never for a line from the people who run the game
        staff ? null : h('span', { class: 'rank-slot', 'data-id': line.from }),
        h('bdi', null, line.name), line.team ? h('em', null, t('chat.teamTag')) : null))
      last = mark
      showRanks()
      log.append(h('p', { class: side + (line.team ? ' team' : '') + (staff ? ' staff' : '') }, h('bdi', null, line.text)))
      while (log.childElementCount > 120) log.firstElementChild!.remove()
      log.scrollTop = log.scrollHeight
      if (box.hidden && !line.mine) {
        unread++
        badge.textContent = String(unread)
        badge.setAttribute('aria-label', t('chat.unread', { n: unread }))
        badge.hidden = false
        toggle.classList.add('fresh')
      }
    },
  }
}
