import { h } from '../dom'

export interface HomeActions {
  create(name: string): Promise<string | null>
  join(name: string, code: string): Promise<string | null>
}

function record(): HTMLElement | null {
  try {
    const r = JSON.parse(localStorage.getItem('shellfall.record') ?? 'null') as { played: number; won: number } | null
    if (!r || !r.played) return null
    return h('p', { class: 'hint' }, `On this device: ${r.won} ${r.won === 1 ? 'win' : 'wins'} in ${r.played} ${r.played === 1 ? 'match' : 'matches'}.`)
  } catch { return null }
}

/** The first screen: pick a name, then create a room or join one by code. */
export function homeScreen(act: HomeActions, invited: string | null, notice: string | null): HTMLElement {
  const name = h('input', { id: 'name', maxLength: 16, autocomplete: 'nickname', placeholder: 'Gunner', value: localStorage.getItem('shellfall.name') ?? '' })
  const code = h('input', { id: 'code', maxLength: 5, autocapitalize: 'characters', autocomplete: 'off', placeholder: 'ABCDE', value: invited ?? '', class: 'code' })
  const err = h('p', { class: 'err', role: 'alert' }, notice ?? '')
  const who = () => {
    const n = name.value.trim() || 'Gunner'
    localStorage.setItem('shellfall.name', n)
    return n
  }
  const go = async (btn: HTMLButtonElement, fn: () => Promise<string | null>) => {
    btn.disabled = true
    err.textContent = ''
    const problem = await fn()
    if (problem) err.textContent = problem
    btn.disabled = false
  }
  const createBtn: HTMLButtonElement = h('button', { type: 'button', class: invited ? 'quiet' : 'primary', onclick: () => go(createBtn, () => act.create(who())) }, 'Create a room')
  const joinBtn: HTMLButtonElement = h('button', { type: 'submit', class: invited ? 'primary' : 'quiet' }, invited ? `Join room ${invited}` : 'Join room')
  const form = h('form', {
    class: 'join',
    onsubmit: (e: Event) => {
      e.preventDefault()
      const c = code.value.trim().toUpperCase()
      if (!/^[A-Z]{5}$/.test(c)) { err.textContent = 'A room code is five letters.'; return }
      void go(joinBtn, () => act.join(who(), c))
    },
  }, h('label', { for: 'code' }, 'Room code'), h('div', { class: 'row' }, code, joinBtn))

  // open lobbies, refreshed while this screen is up
  const rooms = h('div', { class: 'card open', hidden: true })
  const refresh = async () => {
    if (!rooms.isConnected && rooms.dataset.ready) return clearInterval(timer)
    rooms.dataset.ready = '1'
    try {
      const r = (await (await fetch('/api/rooms')).json()) as { rooms?: { code: string; host: string; players: number; seats: number; map: string; teams: boolean }[] }
      const list = r.rooms ?? []
      rooms.hidden = list.length === 0
      rooms.replaceChildren(h('h2', null, 'Open rooms'), h('ul', null, list.map(o => {
        const btn: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: () => go(btn, () => act.join(who(), o.code)) }, 'Join')
        return h('li', null, h('span', null, h('b', null, `${o.host}'s room`), h('small', null, ` ${o.players} of ${o.seats}${o.teams ? ', teams' : ''}`)), btn)
      })))
    } catch { /* the list is a nicety; the code box still works */ }
  }
  const timer = window.setInterval(refresh, 8000)
  void refresh()

  return h('main', { class: 'home' },
    h('h1', null, 'Shellfall'),
    h('p', { class: 'pitch' }, 'Artillery duels for two to eight tanks. Set your angle, read the wind, and take the hill out from under them.'),
    h('div', { class: 'card' },
      h('label', { for: 'name' }, 'Your name'), name,
      invited ? [form, h('p', { class: 'or' }, 'or start your own'), createBtn] : [createBtn, h('p', { class: 'or' }, 'or join a friend'), form],
      err,
    ),
    rooms,
    h('p', { class: 'hint' }, 'Drag to look around. Scroll or pinch to zoom.'),
    record(),
  )
}
