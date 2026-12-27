import { h } from '../dom'

/** The kind of artwork, matching its folder in public/art. */
export type ArtKind = 'shell' | 'gear' | 'up' | 'menu' | 'medal' | 'tank' | 'map'

/** Where the picture of one thing is served from. The files are in public/art, one folder for each kind. */
export const art = (kind: ArtKind, id: string): string => `/art/${kind}/${id}.webp`

/** A picture that is decoration only: what it shows is always named in words beside it. */
export function picture(kind: ArtKind, id: string, cls = 'art'): HTMLImageElement {
  return h('img', { class: cls, src: art(kind, id), alt: '', loading: 'lazy', decoding: 'async', draggable: false })
}

/** the one wide picture behind the loading screen and the wait to join a room */
export const KEY_ART = '/art/key.webp'
