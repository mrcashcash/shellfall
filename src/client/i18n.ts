import { WEAPONS, WEAPON_IDS } from '../shared/weapons'
import { en } from './lang/en'
import { he } from './lang/he'

export type Lang = 'en' | 'he'
export type Key = keyof typeof en
export type Vars = Record<string, string | number>

/** Each language under its own name, for the picker. */
export const LANGS: Record<Lang, string> = { en: 'English', he: 'עברית' }
const DICTS: Record<Lang, Record<string, string>> = { en, he }
const RTL: readonly Lang[] = ['he']
const STORE = 'shellfall.lang'
const isLang = (v: unknown): v is Lang => typeof v === 'string' && Object.hasOwn(DICTS, v)

/** The language to show: a saved choice if there is one, else Hebrew for a Hebrew browser, else English. */
export function pickLang(saved: string | null | undefined, browserLanguages: readonly string[]): Lang {
  if (isLang(saved)) return saved
  const first = (browserLanguages[0] ?? '').toLowerCase()
  // "iw" is the old code for Hebrew, which some browsers still send
  return /^(he|iw)(-|$)/.test(first) ? 'he' : 'en'
}

/** Puts `vars` into the `{name}` places of a template. A place with nothing to fill it is left as written. */
export function format(template: string, vars?: Vars): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(vars, name) ? String(vars[name]) : whole))
}

/** One string by key: from the language asked for, else from English, else the key itself. */
export function resolve(key: string, primary: Record<string, string>, fallback: Record<string, string>): string {
  return Object.hasOwn(primary, key) ? primary[key] : Object.hasOwn(fallback, key) ? fallback[key] : key
}

function detect(): Lang {
  // with no page (the tests) there is nothing to ask, and English is the source language
  if (typeof document === 'undefined') return 'en'
  let saved: string | null = null
  try { saved = localStorage.getItem(STORE) } catch { /* storage may be shut off */ }
  const nav = typeof navigator === 'undefined' ? undefined : navigator
  return pickLang(saved, nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : [])
}

let current: Lang = detect()

export const lang = (): Lang => current
export const isRtl = (l: Lang = current): boolean => RTL.includes(l)

/** Text for a key known to the dictionary. */
export function t(key: Key, vars?: Vars): string {
  return format(resolve(key, DICTS[current], en), vars)
}

/** Text for a key put together while running, such as one built from an id. An unknown key comes back as it is. */
export function td(key: string, vars?: Vars): string {
  return format(resolve(key, DICTS[current], en), vars)
}

/** True when the dictionary has this key. */
export const has = (key: string): boolean => Object.hasOwn(en, key)

/**
 * A name or line somebody typed, fenced off so that it keeps its own direction inside a sentence
 * of the other direction (a Latin name in Hebrew text, or the other way round).
 */
export const nm = (text: string): string => `\u2068${text}\u2069`

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Why the server refused something. It sends English; text the dictionary does not know is shown as it came. */
export function serverText(why: string, l: Lang = current): string {
  const key = `err.${why}`
  return Object.hasOwn(DICTS[l], key) ? DICTS[l][key] : capital(why)
}

/** A line of bot chat. It is sent as English; a line the dictionary does not know is shown as it came. */
export function botText(line: string, l: Lang = current): string {
  const key = `bot.${line}`
  return Object.hasOwn(DICTS[l], key) ? DICTS[l][key] : line
}

/**
 * What was in a crate. The server says it in English ("$400", "2 Heavy Slug shells", "a shield", "a repair kit");
 * anything not in one of those shapes is shown as it came.
 */
export function crateText(text: string, l: Lang = current): string {
  const say = (key: Key, vars?: Vars) => format(resolve(key, DICTS[l], en), vars)
  if (text === 'a shield') return say('crate.shield')
  if (text === 'a repair kit') return say('crate.repair')
  const shells = /^(\d+) (.+) shells$/.exec(text)
  const id = shells && WEAPON_IDS.find(k => WEAPONS[k].name === shells[2])
  return shells && id ? say('crate.shells', { n: shells[1], name: say(`weapon.${id}.name`) }) : text
}

/** Writes the language and its direction onto the page, and hands the stylesheet the few words it prints itself. */
function apply(): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.lang = current
  root.dir = isRtl() ? 'rtl' : 'ltr'
  root.style.setProperty('--t-away', JSON.stringify(t('css.away')))
  root.style.setProperty('--t-you', JSON.stringify(t('css.you')))
  root.style.setProperty('--t-replay', JSON.stringify(t('css.replay')))
}

/** Changes the language and remembers the choice. Screens already drawn keep their text until they are redrawn. */
export function setLang(l: Lang): void {
  current = l
  try { localStorage.setItem(STORE, l) } catch { /* the choice then lasts only for this visit */ }
  apply()
}

apply()
