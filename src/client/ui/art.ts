import { h } from '../dom'

/** What a picture is of: a shell, a piece of gear, an upgrade, a choice on the first screen's menu, or a medal. */
export type ArtKind = 'shell' | 'gear' | 'up' | 'menu' | 'medal'

/** Where the picture of one thing is served from. The files are in public/art, one folder for each kind. */
export const art = (kind: ArtKind, id: string): string => `/art/${kind}/${id}.webp`

/** A picture that is decoration only: what it shows is always named in words beside it. */
export function picture(kind: ArtKind, id: string, cls = 'art'): HTMLImageElement {
  return h('img', { class: cls, src: art(kind, id), alt: '', loading: 'lazy', decoding: 'async', draggable: false })
}

/** the one wide picture behind the loading screen and the wait to join a room */
export const KEY_ART = '/art/key.webp'
