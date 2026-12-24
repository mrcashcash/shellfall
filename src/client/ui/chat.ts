import { h } from '../dom'
import { t } from '../i18n'
import type { Link } from '../net'
import { reportBox } from './report'
import { EMOTES, EMOTE_GAP_MS, type EmoteId } from '../../shared/protocol'

export interface Chat { el: HTMLElement; add(name: string, text: string, mine: boolean, team?: boolean): void; setLink(l: Link | null): void; /** shows the team-only switch while I am on a team */ setTeams(on: boolean): void }

export function createChat(): Chat {
  let link: Link | null = null
  let unread = 0
  const log = h('div', { class: 'log', 'aria-live': 'polite' })
  const input = h('input', { maxLength: 200, placeholder: t('chat.placeholder'), 'aria-label': t('chat.label'), autocomplete: 'off' })
  const badge = h('span', { class: 'badge', hidden: true })
  const quick = h('div', { class: 'quick' }, [t('chat.quick.1'), t('chat.quick.2'), t('chat.quick.3'), t('chat.quick.4')].map(text =>
    h('button', { type: 'button', class: 'quiet', onclick: () => link?.send({ t: 'chat', text }) }, text)))
  // the server lets one emote through every EMOTE_GAP_MS, so the row rests for that long after a press
  const emotes = h('div', { class: 'emotes', role: 'group', 'aria-label': t('chat.emotes') })
  for (const id of Object.keys(EMOTES) as EmoteId[]) {
    emotes.append(h('button', {
      type: 'button', class: 'quiet', title: t(`emote.${id}`), 'aria-label': t('chat.emote.label', { name: t(`emote.${id}`) }),
      onclick: () => {
        if (!link?.send({ t: 'emote', emote: id })) return
        for (const b of emotes.querySelectorAll('button')) b.disabled = true
        setTimeout(() => { for (const b of emotes.querySelectorAll('button')) b.disabled = false }, EMOTE_GAP_MS)
      },
    }, EMOTES[id]))
  }
  const teamOnly: HTMLInputElement = h('input', { type: 'checkbox' })
  const teamRow = h('label', { class: 'team-only', hidden: true }, teamOnly, ' ', t('chat.teamOnly'))
  const box = h('div', { class: 'chatbox', hidden: true }, log, quick, emotes, h('form', {
    onsubmit: (e: Event) => {
      e.preventDefault()
      const text = input.value.trim()
      if (text) link?.send({ t: 'chat', text, ...(teamOnly.checked && !teamRow.hidden ? { team: true } : {}) })
      input.value = ''
    },
  }, teamRow, input, h('button', { type: 'submit', class: 'quiet' }, t('chat.send'))),
    h('button', { type: 'button', class: 'link report-open', onclick: () => { if (link) reportBox(link) } }, t('report.open')))
  const toggle = h('button', {
    type: 'button', class: 'quiet chat-toggle', 'aria-expanded': 'false',
    onclick: () => {
      box.hidden = !box.hidden
      toggle.setAttribute('aria-expanded', String(!box.hidden))
      unread = 0
      badge.hidden = true
      if (!box.hidden) { input.focus(); log.scrollTop = log.scrollHeight }
    },
  }, t('chat.toggle'), badge)
  return {
    el: h('div', { class: 'chat' }, box, toggle),
    setLink: l => { link = l; if (!l) { log.replaceChildren(); box.hidden = true } },
    setTeams: on => { teamRow.hidden = !on; if (!on) teamOnly.checked = false },
    add(name, text, mine, team) {
      // names and lines are whatever people typed: each keeps its own direction
      log.append(h('p', { class: (mine ? 'mine' : '') + (team ? ' team' : '') }, h('b', null, h('bdi', null, name)), team ? h('i', null, ' ' + t('chat.teamTag')) : null, ' ', h('bdi', null, text)))
      while (log.childElementCount > 60) log.firstElementChild!.remove()
      log.scrollTop = log.scrollHeight
      if (box.hidden && !mine) { unread++; badge.textContent = String(unread); badge.hidden = false }
    },
  }
}
