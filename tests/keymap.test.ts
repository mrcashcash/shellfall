import { describe, expect, it } from 'vitest'
import { ACTIONS, DEFAULT_KEYS, actionFor, bindingFor, canBind, cleanKeys, keyLabel, setBinding } from '../src/shared/keymap'

describe('the keys a player starts with', () => {
  it('gives every action its own key', () => {
    expect(new Set(ACTIONS.map(a => DEFAULT_KEYS[a])).size).toBe(ACTIONS.length)
  })
  it('is what the game always used', () => {
    expect(bindingFor('fire', {})).toBe('Space')
    expect(actionFor('ArrowLeft', {})).toBe('left')
    expect(actionFor('KeyW', {})).toBe('powerUp')
    expect(actionFor('KeyT', {})).toBe('chat')
    expect(actionFor('KeyZ', {})).toBeNull()
  })
  it('keeps Page up and Page down as a second way to set power', () => {
    expect(actionFor('PageUp', {})).toBe('powerUp')
    expect(actionFor('PageDown', {})).toBe('powerDown')
  })
})

describe('changing a key', () => {
  it('moves the action to the new key and frees the old one', () => {
    const r = setBinding({}, 'fire', 'KeyF')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(bindingFor('fire', r.keys)).toBe('KeyF')
    expect(actionFor('KeyF', r.keys)).toBe('fire')
    expect(actionFor('Space', r.keys)).toBeNull()
  })
  it('refuses a key another action uses, and says which', () => {
    expect(setBinding({}, 'fire', 'KeyW')).toEqual({ ok: false, clash: 'powerUp' })
    const moved = setBinding({}, 'powerUp', 'KeyR')
    if (!moved.ok) throw new Error('should have moved')
    expect(setBinding(moved.keys, 'fire', 'KeyR')).toEqual({ ok: false, clash: 'powerUp' })
    // the key that was given up is free again
    expect(setBinding(moved.keys, 'fire', 'KeyW').ok).toBe(true)
  })
  it('refuses Escape, Tab and the keys the browser keeps', () => {
    for (const code of ['Escape', 'Tab', 'F5', 'F11', 'MetaLeft', 'ControlLeft', 'AltRight', 'ShiftLeft', 'Enter', 'KeyH', '']) {
      expect(canBind(code)).toBe(false)
      expect(setBinding({}, 'fire', code)).toEqual({ ok: false })
    }
  })
  it('lets an action take a spare key, which then does only that', () => {
    const r = setBinding({}, 'fire', 'PageUp')
    if (!r.ok) throw new Error('should have moved')
    expect(actionFor('PageUp', r.keys)).toBe('fire')
  })
  it('does not store a key that is the default', () => {
    const a = setBinding({}, 'fire', 'KeyF')
    if (!a.ok) throw new Error()
    const b = setBinding(a.keys, 'fire', 'Space')
    expect(b).toEqual({ ok: true, keys: {} })
  })
  it('leaves what was saved untouched', () => {
    const saved = {}
    setBinding(saved, 'fire', 'KeyF')
    expect(saved).toEqual({})
  })
})

describe('keys read back from storage', () => {
  it('keeps good ones', () => {
    expect(cleanKeys({ fire: 'KeyF', chat: 'KeyC' })).toEqual({ fire: 'KeyF', chat: 'KeyC' })
    // two actions that swapped keys
    expect(cleanKeys({ powerUp: 'KeyS', powerDown: 'KeyW' })).toEqual({ powerUp: 'KeyS', powerDown: 'KeyW' })
  })
  it('drops anything that is not an action with a usable key', () => {
    expect(cleanKeys({ fire: 'Escape', dance: 'KeyF', chat: 7, left: 'KeyJ' })).toEqual({ left: 'KeyJ' })
  })
  it('goes back to the defaults when two actions would share a key, or the data is not a list of keys', () => {
    expect(cleanKeys({ fire: 'KeyW' })).toEqual({})
    expect(cleanKeys({ fire: 'KeyF', chat: 'KeyF' })).toEqual({})
    for (const raw of [null, 'x', 4, [], undefined]) expect(cleanKeys(raw)).toEqual({})
  })
})

describe('what a key is called', () => {
  it('is short and readable', () => {
    expect(keyLabel('KeyW')).toBe('W')
    expect(keyLabel('Digit4')).toBe('4')
    expect(keyLabel('ArrowLeft')).toBe('←')
    expect(keyLabel('Space')).toBe('Space')
    expect(keyLabel('Numpad5')).toBe('Num 5')
  })
})
