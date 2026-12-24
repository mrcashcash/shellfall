import { h } from '../dom'
import { t } from '../i18n'

/** What the game keeps about a player, in plain words, with the way to erase it. */
export function privacyScreen(act: { back(): void; tables(): void }): HTMLElement {
  const part = (n: 1 | 2 | 3 | 4 | 5) => [h('h2', null, t(`privacy.${n}.title`)), h('p', null, t(`privacy.${n}.text`))]
  return h('aside', { class: 'side privacy', 'aria-label': t('privacy.title') },
    h('header', { class: 'side-head' }, h('h1', null, t('privacy.title')), h('button', { type: 'button', class: 'quiet', onclick: () => act.back() }, t('privacy.back'))),
    ...([1, 2, 3, 4, 5] as const).flatMap(part),
    h('button', { type: 'button', class: 'quiet', onclick: () => act.tables() }, t('privacy.erase')),
  )
}
