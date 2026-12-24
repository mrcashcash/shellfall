import { describe, expect, it } from 'vitest'
import { chatKey, sameSpeaker } from '../src/shared/chat'
import { en } from '../src/client/lang/en'
import { he } from '../src/client/lang/he'

describe('the keys of the chat', () => {
  it('opens on T when it is shut and nobody is typing', () => {
    expect(chatKey('t', { open: false, typing: false })).toBe('open')
    expect(chatKey('T', { open: false, typing: false })).toBe('open')
  })
  it('never opens while someone types somewhere else, so a T in a name stays a T', () => {
    expect(chatKey('t', { open: false, typing: true })).toBeNull()
  })
  it('shuts on Escape while open, even from its own text box', () => {
    expect(chatKey('Escape', { open: true, typing: true })).toBe('close')
    expect(chatKey('Escape', { open: false, typing: false })).toBeNull()
  })
  it('leaves every other key alone', () => {
    expect(chatKey('Enter', { open: false, typing: false })).toBeNull()
    expect(chatKey('t', { open: true, typing: false })).toBeNull()
  })
})

describe('lines that follow one another', () => {
  it('are joined under one name when the same person speaks again soon', () => {
    expect(sameSpeaker({ from: 'a', at: 1000, team: false }, { from: 'a', at: 30_000, team: false })).toBe(true)
  })
  it('are not joined across people, a long silence, or a change between everyone and the team', () => {
    expect(sameSpeaker({ from: 'a', at: 0 }, { from: 'b', at: 10 })).toBe(false)
    expect(sameSpeaker({ from: 'a', at: 0 }, { from: 'a', at: 200_000 })).toBe(false)
    expect(sameSpeaker({ from: 'a', at: 0, team: true }, { from: 'a', at: 10 })).toBe(false)
    expect(sameSpeaker(null, { from: 'a', at: 10 })).toBe(false)
  })
})

describe('the chat window', () => {
  it('has its new words in both languages', () => {
    for (const k of ['chat.title', 'chat.close', 'chat.empty', 'chat.hint', 'chat.toggle.label', 'chat.unread'])
      for (const d of [en, he] as Record<string, string>[]) expect(d[k], k).toBeTruthy()
  })
})
