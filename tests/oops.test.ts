import { describe, expect, it } from 'vitest'
import { OOPS_MAX_PER_VISIT, oopsGate, tidyOops } from '../src/shared/oops'

describe('a crash report, before it is sent or stored', () => {
  it('keeps what went wrong, where in the code, which screen and which browser, each cut to size', () => {
    const r = tidyOops({ msg: 'x'.repeat(900), stack: 's'.repeat(9000), page: '/r/ABCDE', ua: 'u'.repeat(900), build: 'index-abc.js' })!
    expect(r.msg).toHaveLength(300)
    expect(r.stack).toHaveLength(2000)
    expect(r.ua).toHaveLength(200)
    expect(r.build).toBe('index-abc.js')
  })
  it('names the kind of screen, never the room, replay or tournament code', () => {
    expect(tidyOops({ msg: 'm', page: '/r/ABCDE' })!.page).toBe('/r')
    expect(tidyOops({ msg: 'm', page: '/t/QWERT' })!.page).toBe('/t')
    expect(tidyOops({ msg: 'm', page: '/' })!.page).toBe('/')
    expect(tidyOops({ msg: 'm', page: 'https://evil.example/x?token=1' })!.page).toBe('/')
  })
  it('takes addresses down to their path, so nothing typed into a link travels with the report', () => {
    const r = tidyOops({ msg: 'failed at https://game.example/assets/index-abc.js?session=SECRET#frag', stack: 'at f (http://localhost:8787/assets/index-abc.js?token=SECRET:1:22)' })!
    expect(r.msg).not.toContain('SECRET')
    expect(r.stack).not.toContain('SECRET')
    expect(r.stack).toContain('/assets/index-abc.js')
    expect(r.stack).toContain(':1:22')
  })
  it('refuses what is not a report', () => {
    expect(tidyOops(null)).toBeNull()
    expect(tidyOops('boom')).toBeNull()
    expect(tidyOops({ msg: '   ' })).toBeNull()
    expect(tidyOops({ msg: 42 })).toBeNull()
    expect(tidyOops({ stack: 'only a stack' })).toBeNull()
  })
  it('gives the same key to the same fault whatever the browser, and another key to another fault', () => {
    const a = tidyOops({ msg: 'boom', stack: 'at f (x.js:1:2)', ua: 'one' })!, b = tidyOops({ msg: 'boom', stack: 'at f (x.js:1:2)', ua: 'two' })!
    expect(a.key).toBe(b.key)
    expect(tidyOops({ msg: 'other', stack: 'at f (x.js:1:2)' })!.key).not.toBe(a.key)
    expect(a.key).toMatch(/^[0-9a-f]{8}$/)
  })
})

describe('how many reports one visit may send', () => {
  it('sends a fault once, and stops altogether after a few different ones', () => {
    const may = oopsGate()
    expect(may('a')).toBe(true)
    expect(may('a')).toBe(false)
    for (let i = 1; i < OOPS_MAX_PER_VISIT; i++) expect(may(`k${i}`)).toBe(true)
    expect(may('one too many')).toBe(false)
  })
})
