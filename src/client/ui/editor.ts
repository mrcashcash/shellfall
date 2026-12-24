import { confirmBox } from './dialog'
import { brush, decodeMap, encodeMap, type Brush } from '../../shared/custommap'
import { MAPS } from '../../shared/match'
import type { MapId } from '../../shared/types'
import { makeRng } from '../../shared/rng'
import { flatTerrain, generateTerrain, heightAt } from '../../shared/terrain'
import type { Terrain } from '../../shared/types'
import type { Game } from '../game'
import { h } from '../dom'
import { token } from '../net'
import { nm, t } from '../i18n'

interface SavedMap { name: string; data: string }
const KEY = 'shellfall.maps', MOST = 12

export function savedMaps(): SavedMap[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((m): m is SavedMap => !!m && typeof m.name === 'string' && !!decodeMap(m.data)) : []
  } catch { return [] }
}

type Tool = 'look' | Brush
const TOOL_IDS: Tool[] = ['look', 'raise', 'lower', 'smooth', 'flatten']

/** The map editor: paint the ground with brushes, keep maps on this device, and play on one. */
export function editorScreen(game: Game, canvas: HTMLCanvasElement, act: { back(): void; play(data: string): void }): HTMLElement {
  let terrain: Terrain = generateTerrain(makeRng(Date.now() >>> 0), 'plains')
  let tool: Tool = 'raise', level = 0, painting = false, changed = false
  game.edit(terrain)

  const size = h('input', { type: 'range', id: 'ed-size', min: '4', max: '40', value: '14' }) as HTMLInputElement
  const force = h('input', { type: 'range', id: 'ed-force', min: '1', max: '10', value: '4' }) as HTMLInputElement
  const note = h('p', { class: 'note', role: 'status' }, t('tool.raise.tip') + '.')
  const say = (text: string) => { note.textContent = text }

  const toolRow = h('div', { class: 'tools', role: 'group', 'aria-label': t('editor.brush') }, TOOL_IDS.map(id => {
    const tip = t(`tool.${id}.tip`)
    const b: HTMLButtonElement = h('button', { type: 'button', class: id === tool ? 'on' : '', 'aria-pressed': String(id === tool), title: tip, onclick: () => {
      tool = id
      for (const el of toolRow.children) { el.classList.toggle('on', el === b); el.setAttribute('aria-pressed', String(el === b)) }
      say(tip + '.')
    } }, t(`tool.${id}.name`))
    return b
  }))

  // one dab under the pointer; held still it keeps working, like a spray can
  let at: { x: number; y: number } | null = null
  const dab = () => {
    if (!at || tool === 'look') return
    const p = game.groundAt(at.x, at.y)
    if (!p) return
    game.patch(brush(terrain, tool, p.x, p.z, Number(size.value), Number(force.value) * 0.35, level))
    changed = true
  }
  const down = (e: PointerEvent) => {
    if (tool === 'look' || e.button !== 0) return
    e.stopImmediatePropagation()
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    painting = true
    at = { x: e.clientX, y: e.clientY }
    const p = game.groundAt(at.x, at.y)
    if (p) level = heightAt(terrain, p.x, p.z)
    dab()
  }
  const move = (e: PointerEvent) => {
    if (!painting) return
    e.stopImmediatePropagation()
    at = { x: e.clientX, y: e.clientY }
  }
  const up = (e: PointerEvent) => {
    if (!painting) return
    e.stopImmediatePropagation()
    painting = false
    at = null
  }
  const timer = window.setInterval(() => { if (painting) dab() }, 40)
  canvas.addEventListener('pointerdown', down, true)
  canvas.addEventListener('pointermove', move, true)
  canvas.addEventListener('pointerup', up, true)
  canvas.addEventListener('pointercancel', up, true)
  const close = () => {
    window.clearInterval(timer)
    canvas.removeEventListener('pointerdown', down, true)
    canvas.removeEventListener('pointermove', move, true)
    canvas.removeEventListener('pointerup', up, true)
    canvas.removeEventListener('pointercancel', up, true)
  }

  const show = (next: Terrain, text: string) => { terrain = next; changed = false; game.edit(terrain); say(text) }
  const from = h('select', { id: 'ed-from' },
    h('option', { value: 'flat' }, t('editor.flat')),
    MAPS.map(m => h('option', { value: m, selected: m === 'plains' }, t(`map.${m}`)))) as HTMLSelectElement
  const fresh = h('button', { type: 'button', class: 'quiet', onclick: async () => {
    if (changed && !(await confirmBox(t('editor.confirm.restart'), t('dialog.discard'), { danger: true }))) return
    show(from.value === 'flat' ? flatTerrain(12) : generateTerrain(makeRng(Date.now() >>> 0), from.value as MapId), t('editor.fresh'))
  } }, t('editor.restart'))

  const name = h('input', { id: 'ed-name', maxlength: '24', placeholder: t('editor.name.default'), autocomplete: 'off' }) as HTMLInputElement
  const list = h('ul', { class: 'maps' })
  const drawList = () => {
    const maps = savedMaps()
    list.replaceChildren(...(maps.length ? maps.map((m, i) => h('li', null,
      h('span', { dir: 'auto' }, m.name),
      h('button', { type: 'button', class: 'quiet', onclick: async () => {
        if (changed && !(await confirmBox(t('editor.confirm.open'), t('dialog.discard'), { danger: true }))) return
        name.value = m.name
        show({ ...flatTerrain(0), h: decodeMap(m.data)! }, t('editor.opened', { name: nm(m.name) }))
      } }, t('editor.open')),
      h('button', { type: 'button', class: 'quiet', 'aria-label': t('editor.delete.label', { name: nm(m.name) }), onclick: async () => {
        if (!(await confirmBox(t('editor.confirm.delete', { name: nm(m.name) }), t('dialog.delete'), { danger: true }))) return
        localStorage.setItem(KEY, JSON.stringify(savedMaps().filter((_, k) => k !== i)))
        drawList()
        say(t('editor.deleted', { name: nm(m.name) }))
      } }, t('editor.delete')))) : [h('li', { class: 'none' }, t('editor.none'))]))
  }
  drawList()
  const save = h('button', { type: 'button', class: 'quiet', onclick: () => {
    const title = name.value.trim() || t('editor.name.default'), maps = savedMaps().filter(m => m.name !== title)
    if (maps.length >= MOST) { say(t('editor.limit', { n: MOST })); return }
    try {
      localStorage.setItem(KEY, JSON.stringify([{ name: title, data: encodeMap(terrain.h) }, ...maps]))
      changed = false
      drawList()
      say(t('editor.saved', { name: nm(title) }))
    } catch { say(t('editor.saveFailed')) }
  } }, t('editor.save'))

  // sharing: the server keeps the map under a code that anyone can open here
  const share: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: async () => {
    share.disabled = true
    try {
      const r = (await (await fetch('/api/maps', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: token(), data: encodeMap(terrain.h), ...(listIt.checked ? { name: name.value } : {}) }) })).json()) as { code?: string; listed?: boolean }
      say(r.code ? t(r.listed ? 'editor.shared.listed' : listIt.checked ? 'editor.shared.unlisted' : 'editor.shared', { code: r.code }) : t('editor.share.failed'))
    } catch { say(t('editor.share.failed')) }
    share.disabled = false
  } }, t('editor.share'))
  const listIt = h('input', { type: 'checkbox' }) as HTMLInputElement
  // maps other people chose to list: open one, say you like it, or report it
  const shelf = h('div', { class: 'shelf', hidden: true })
  let sort: 'new' | 'liked' = 'new'
  const vote = (code: string, kind: 'like' | 'report') => fetch(`/api/maps/${code}/${kind}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: token() }) })
  async function loadShelf(): Promise<void> {
    try {
      const maps = ((await (await fetch(`/api/maps?sort=${sort}`)).json()) as { maps?: { code: string; name: string; likes: number }[] }).maps ?? []
      shelf.replaceChildren(
        h('div', { class: 'row' }, (['new', 'liked'] as const).map(s => h('button', { type: 'button', class: s === sort ? 'quiet on' : 'quiet', onclick: () => { sort = s; void loadShelf() } }, t(`editor.shelf.${s}`)))),
        maps.length === 0 ? h('p', { class: 'note' }, t('editor.shelf.empty')) : h('ul', null, maps.map(m => {
          const likes = h('span', null, String(m.likes))
          return h('li', null, h('bdi', null, m.name),
            h('span', { class: 'row' },
              h('button', { type: 'button', class: 'quiet', onclick: () => { codeBox.value = m.code; openCode.click() } }, t('editor.shelf.open')),
              h('button', { type: 'button', class: 'quiet', onclick: async () => { const r = (await (await vote(m.code, 'like')).json().catch(() => ({}))) as { likes?: number }; if (typeof r.likes === 'number') likes.textContent = String(r.likes) } }, t('editor.shelf.like'), ' ', likes),
              h('button', { type: 'button', class: 'link', onclick: async (e: Event) => { await vote(m.code, 'report'); (e.target as HTMLButtonElement).disabled = true; say(t('editor.shelf.reported')) } }, t('editor.shelf.report'))))
        })))
    } catch { shelf.replaceChildren(h('p', { class: 'note' }, t('editor.share.failed'))) }
  }
  const browse = h('button', { type: 'button', class: 'quiet', onclick: () => { shelf.hidden = !shelf.hidden; if (!shelf.hidden) void loadShelf() } }, t('editor.shelf'))
  const codeBox = h('input', { id: 'ed-code', maxlength: '8', autocomplete: 'off', dir: 'ltr', spellcheck: 'false' }) as HTMLInputElement
  const openCode: HTMLButtonElement = h('button', { type: 'button', class: 'quiet', onclick: async () => {
    const code = codeBox.value.trim().toUpperCase()
    if (!/^[A-Z0-9]{8}$/.test(code)) { say(t('editor.code.bad')); return }
    if (changed && !(await confirmBox(t('editor.confirm.open'), t('dialog.discard'), { danger: true }))) return
    try {
      const r = (await (await fetch(`/api/maps/${code}`)).json()) as { data?: string }
      const heights = decodeMap(r.data)
      if (!heights) { say(t('editor.code.gone')); return }
      show({ ...flatTerrain(0), h: heights }, t('editor.opened', { name: code }))
    } catch { say(t('editor.share.failed')) }
  } }, t('editor.code.open'))

  return h('aside', { class: 'editor', 'aria-label': t('home.editor') },
    h('h1', null, t('home.editor')),
    toolRow,
    h('label', { for: 'ed-size' }, t('editor.size')), size,
    h('label', { for: 'ed-force' }, t('editor.force')), force,
    note,
    h('label', { for: 'ed-from' }, t('editor.from')), h('div', { class: 'row' }, from, fresh),
    h('label', { for: 'ed-name' }, t('editor.name')), h('div', { class: 'row' }, name, save),
    list,
    h('label', { class: 'pick check' }, listIt, ' ', t('editor.listIt')),
    share,
    browse,
    shelf,
    h('label', { for: 'ed-code' }, t('editor.code')), h('div', { class: 'row' }, codeBox, openCode),
    h('button', { type: 'button', class: 'primary', onclick: () => { close(); act.play(encodeMap(terrain.h)) } }, t('editor.play')),
    h('button', { type: 'button', class: 'quiet', onclick: async () => {
      if (changed && !(await confirmBox(t('editor.confirm.leave'), t('dialog.discard'), { danger: true }))) return
      close()
      act.back()
    } }, t('editor.back')),
  )
}
