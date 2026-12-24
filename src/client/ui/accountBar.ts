import { ADMIN_PASSWORD_MIN, PASSWORD_MIN } from '../../shared/account'
import { ACCOUNT_EVENT, account, changePassword, login, logout, refresh, status } from '../account'
import { h } from '../dom'
import { nm, t } from '../i18n'
import { confirmBox, open } from './dialog'

/** set for one page load after the server ended the session, so the first screen can say so */
const SAID = 'shellfall.loggedOut'

/** A form in a box: its fields, one line for what went wrong, and the two buttons. `send` gives the problem, or null when it is done. */
function formBox(title: string, note: string | null, fields: HTMLElement[], ok: string, send: () => Promise<string | null>, done: () => void): void {
  open(title, close => {
    const err = h('p', { class: 'err', role: 'alert' })
    const go: HTMLButtonElement = h('button', { type: 'submit', class: 'primary' }, ok)
    const form = h('form', { class: 'box-form', onsubmit: async (e: Event) => {
      e.preventDefault()
      go.disabled = true
      err.textContent = ''
      const problem = await send()
      go.disabled = false
      if (problem) { err.textContent = problem; return }
      close()
      done()
    } }, h('h2', null, title), note ? h('p', { class: 'note' }, note) : null, ...fields, err,
      h('div', { class: 'box-row' }, h('button', { type: 'button', class: 'quiet', onclick: close }, t('dialog.cancel')), go))
    return [form]
  }, () => {})
}

const field = (label: string, input: HTMLInputElement) => h('label', { class: 'field' }, label, input)

function loginBox(): void {
  const name = h('input', { name: 'username', autocomplete: 'username', autocapitalize: 'none', spellcheck: false, maxLength: 20, required: true, dir: 'ltr' })
  const pass = h('input', { name: 'password', type: 'password', autocomplete: 'current-password', maxLength: 128, required: true, dir: 'ltr' })
  formBox(t('account.login.title'), t('account.login.note'), [field(t('account.username'), name), field(t('account.password'), pass)], t('account.login'), async () => {
    const problem = await login(name.value.trim(), pass.value)
    return problem ? t(problem === 'unreachable' ? 'net.unreachable' : `account.${problem}`) : null
    // every screen reads the player's notes as it is drawn: the page starts again with the account's
  }, () => location.reload())
}

/** asked once for each time the page is loaded, so closing the box does not bring it straight back */
let askedForOwn = false

function passwordBox(say: (text: string) => void, note: string | null = null): void {
  const old = h('input', { type: 'password', autocomplete: 'current-password', maxLength: 128, required: true, dir: 'ltr' })
  const next = h('input', { type: 'password', autocomplete: 'new-password', minLength: PASSWORD_MIN, maxLength: 128, required: true, dir: 'ltr' })
  formBox(t('account.password.change'), note, [field(t('account.password.old'), old), field(t('account.password.new'), next)], t('account.password.change'), async () => {
    const problem = await changePassword(old.value, next.value)
    return problem === null ? null : problem === 'short' ? t('account.password.short', { n: account()?.role === 'user' ? PASSWORD_MIN : ADMIN_PASSWORD_MIN }) : problem === 'wrong' ? t('account.password.wrong') : problem === 'same' ? t('account.password.same') : problem === 'busy' ? t('account.busy') : t('net.unreachable')
  }, () => say(t('account.password.done')))
}

/**
 * The strip at the head of the first screen: who is playing, what their account holds, and the way in and out.
 * Under it, anything the operator has to say. A guest is told plainly that their progress stays on the device.
 */
export function accountBar(): HTMLElement {
  const line = h('div', { class: 'account' })
  const said = h('p', { class: 'note', role: 'status', hidden: true })
  const notice = h('p', { class: 'notice', role: 'status', hidden: true })
  const say = (text: string) => { said.textContent = text; said.hidden = !text }
  const draw = () => {
    const a = account()
    if (!a) {
      line.replaceChildren(h('span', { class: 'note' }, t('account.guest')), h('button', { type: 'button', class: 'quiet tiny', onclick: loginBox }, t('account.login')))
      return
    }
    const out: HTMLButtonElement = h('button', { type: 'button', class: 'link', onclick: async () => {
      if (!(await confirmBox(t('account.logout.confirm'), t('account.logout')))) return
      out.disabled = true
      await logout()
      location.reload()
    } }, t('account.logout'))
    line.replaceChildren(
      h('span', { class: 'who' }, t('account.as', { name: nm(a.username) })),
      h('span', { class: 'bank', title: t('account.bank.title') }, t('account.bank', { money: a.bank.toLocaleString('en-US') })),
      h('span', { class: 'acts' },
        a.role !== 'user' ? h('a', { class: 'link', href: '/admin' }, t('account.admin')) : null,
        h('button', { type: 'button', class: 'link', onclick: () => passwordBox(say) }, t('account.password.change')),
        out),
    )
  }
  const onChange = () => { if (!line.isConnected) return window.removeEventListener(ACCOUNT_EVENT, onChange); draw() }
  window.addEventListener(ACCOUNT_EVENT, onChange)
  draw()
  if (account()?.mustChange && !askedForOwn) { askedForOwn = true; passwordBox(say, t('account.password.must')) }
  const was = account()
  // the bank may have changed in a match just played, and a session can have ended since the page was drawn
  // Logged out by the server: the device is a guest again, and every screen has to be drawn again from the guest's notes,
  // so the page starts over and says why once it is back.
  void refresh().then(now => {
    if (!was || now) return
    try { sessionStorage.setItem(SAID, '1') } catch { /* then it goes unsaid */ }
    location.reload()
  })
  try { if (sessionStorage.getItem(SAID)) { sessionStorage.removeItem(SAID); say(t('account.expired')) } } catch { /* nothing to say */ }
  void status().then(s => {
    const soon = s.rooms && s.closingAt && s.closingAt > Date.now() ? t('status.closing', { when: new Date(s.closingAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) }) : ''
    const lines = [s.notice, soon, !s.guests && !account() ? t('account.needLogin') : '', !s.rooms ? t('net.shut') : ''].filter(Boolean)
    notice.textContent = lines.join(' ')
    notice.dir = 'auto'
    notice.hidden = lines.length === 0
  })
  return h('div', { class: 'account-bar' }, line, said, notice)
}
