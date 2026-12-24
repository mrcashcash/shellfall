import { describe, expect, it } from 'vitest'
import { MEDALS } from '../src/shared/achievements'
import { LEVELS } from '../src/shared/campaign'
import { MAPS, MODES } from '../src/shared/match'
import { EMOTES } from '../src/shared/protocol'
import { BODIES, ITEM_IDS, UPGRADE_IDS, WEAPONS, WEAPON_IDS } from '../src/shared/weapons'
import { botText, crateText, format, lang, pickLang, resolve, serverText, t } from '../src/client/i18n'
import { en } from '../src/client/lang/en'
import { he } from '../src/client/lang/he'
import { PAINTS } from '../src/client/looks'
import page from '../index.html?raw'

const E = en as Record<string, string>, H = he as Record<string, string>
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()

describe('format', () => {
  it('fills named placeholders', () => {
    expect(format('{name} fires {weapon}', { name: 'Ada', weapon: 'Slug' })).toBe('Ada fires Slug')
    expect(format('Round {n} of {n}', { n: 3 })).toBe('Round 3 of 3')
    expect(format('nothing to fill')).toBe('nothing to fill')
  })
  it('leaves unknown placeholders visible', () => {
    expect(format('{a} and {b}', { a: 1 })).toBe('1 and {b}')
    expect(format('{a}')).toBe('{a}')
  })
  it('does not fill from values it has just put in', () => {
    expect(format('{a}', { a: '{b}', b: 'x' })).toBe('{b}')
  })
})

describe('pickLang', () => {
  it('lets a saved choice win', () => {
    expect(pickLang('he', ['en-US'])).toBe('he')
    expect(pickLang('en', ['he-IL'])).toBe('en')
  })
  it('reads Hebrew from the browser', () => {
    expect(pickLang(null, ['he-IL'])).toBe('he')
    expect(pickLang(null, ['he'])).toBe('he')
    expect(pickLang(null, ['HE-il'])).toBe('he')
    // the old code for Hebrew, still sent by some browsers
    expect(pickLang(null, ['iw'])).toBe('he')
  })
  it('falls back to English for anything else', () => {
    expect(pickLang(null, ['fr-FR', 'he-IL'])).toBe('en')
    expect(pickLang(null, ['en-GB'])).toBe('en')
    expect(pickLang(null, [])).toBe('en')
    expect(pickLang('xx', ['de'])).toBe('en')
    expect(pickLang('xx', ['he-IL'])).toBe('he')
    expect(pickLang(undefined, ['hello'])).toBe('en')
  })
})

describe('the dictionaries', () => {
  it('has a Hebrew string for every English key, and nothing extra', () => {
    expect(Object.keys(E).filter(k => !Object.hasOwn(H, k))).toEqual([])
    expect(Object.keys(H).filter(k => !Object.hasOwn(E, k))).toEqual([])
  })
  it('keeps every placeholder of an English string in its Hebrew string', () => {
    const wrong = Object.keys(E).filter(k => holes(E[k]).join() !== holes(H[k] ?? '').join())
    expect(wrong).toEqual([])
  })
  it('has no empty string in either language', () => {
    expect(Object.keys(H).filter(k => !H[k].trim())).toEqual([])
    expect(Object.keys(E).filter(k => !E[k].trim())).toEqual([])
  })
  it('writes Hebrew in Hebrew letters, and the name of the game in Latin ones', () => {
    // a few values are the same in both languages on purpose: bare placeholders and key names
    const latinOnly = Object.keys(H).filter(k => !/[\u0590-\u05ff]/.test(H[k]) && /[A-Za-z]/.test(H[k].replace(/\{\w+\}/g, '').replace(/Shellfall|Esc|Shift|[A-Z] \/ [A-Z]|\b[A-Z]\b/g, '')))
    expect(latinOnly).toEqual([])
    for (const k of Object.keys(H)) expect(H[k]).not.toMatch(/של[- ]?פול|שלפול/)
  })
  it('takes its English from the shared tables', () => {
    for (const id of WEAPON_IDS) { expect(E[`weapon.${id}.name`]).toBe(WEAPONS[id].name); expect(E[`weapon.${id}.desc`]).toBe(WEAPONS[id].desc) }
    for (const id of ITEM_IDS) expect(E[`item.${id}.name`]).toBeTruthy()
    for (const id of UPGRADE_IDS) expect(E[`upgrade.${id}.desc`]).toBeTruthy()
    for (const id of MODES) { expect(E[`mode.${id}.name`]).toBeTruthy(); expect(E[`mode.${id}.desc`]).toBeTruthy() }
    for (const id of MAPS) expect(E[`map.${id}`]).toBeTruthy()
    BODIES.forEach((b, i) => { expect(E[`body.${i}.name`]).toBe(b.name); expect(E[`body.${i}.desc`]).toBe(b.desc) })
    LEVELS.forEach((l, i) => { expect(E[`level.${i}.name`]).toBe(l.name); expect(E[`level.${i}.blurb`]).toBe(l.blurb) })
    for (const m of MEDALS) { expect(E[`medal.${m.id}.name`]).toBe(m.name); expect(E[`medal.${m.id}.how`]).toBe(m.how) }
    for (const id of Object.keys(EMOTES)) expect(E[`emote.${id}`]).toBeTruthy()
    PAINTS.forEach((p, i) => { expect(E[`paint.${i}.name`]).toBe(p.name); if (p.rule) expect(E[`paint.${i}.rule`]).toBe(p.rule) })
  })
  it('keeps the loading line in index.html in step with both dictionaries', () => {
    expect(page).toContain(E['splash.loading'])
    expect(page).toContain(H['splash.loading'])
  })
})

describe('looking a string up', () => {
  it('falls back to English, then to the key itself', () => {
    expect(resolve('a', { a: 'אלף' }, { a: 'A' })).toBe('אלף')
    expect(resolve('a', {}, { a: 'A' })).toBe('A')
    expect(resolve('a', {}, {})).toBe('a')
    // names every object has are not strings in the dictionary
    expect(resolve('constructor', {}, {})).toBe('constructor')
    expect(resolve('toString', {}, {})).toBe('toString')
  })
  it('works with no page to read a language from', () => {
    expect(lang()).toBe('en')
    expect(t('hud.fire')).toBe('Fire')
    expect(t('game.fires', { name: 'Ada', weapon: 'Slug' })).toBe('Ada fires Slug')
    expect(t('no.such.key' as never)).toBe('no.such.key')
  })
  it('shows what the server said when it has no translation for it', () => {
    expect(serverText('not your turn')).toBe('Not your turn')
    expect(serverText('something new from the server')).toBe('Something new from the server')
    expect(serverText('not your turn', 'he')).toBe(H['err.not your turn'])
    expect(serverText('something new', 'he')).toBe('Something new')
  })
  it('translates a bot line it knows and leaves any other chat alone', () => {
    expect(botText('Good shot.')).toBe('Good shot.')
    expect(botText('Good shot.', 'he')).toBe(H['bot.Good shot.'])
    expect(botText('good shot', 'he')).toBe('good shot')
  })
  it('reads what the server says was in a crate', () => {
    expect(crateText('$400', 'he')).toBe('$400')
    expect(crateText('a shield', 'he')).toBe(H['crate.shield'])
    expect(crateText('a repair kit', 'he')).toBe(H['crate.repair'])
    expect(crateText('2 Heavy Slug shells')).toBe('2 Heavy Slug shells')
    expect(crateText('2 Heavy Slug shells', 'he')).toBe(format(H['crate.shells'], { n: 2, name: H['weapon.heavy.name'] }))
    expect(crateText('2 Unheard Of shells', 'he')).toBe('2 Unheard Of shells')
  })
})
