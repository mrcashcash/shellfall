import { describe, expect, it } from 'vitest'
import { portraitKey } from '../src/client/scene/portraitKey'

describe('what tells one tank portrait from another', () => {
  it('is the same for the same tank', () => {
    expect(portraitKey(2, 0xff6b4a, 1)).toBe(portraitKey(2, 0xff6b4a, 1))
  })
  it('differs when the body, the colour or the paint differs', () => {
    const base = portraitKey(2, 0xff6b4a, 1)
    expect(portraitKey(3, 0xff6b4a, 1)).not.toBe(base)
    expect(portraitKey(2, 0x7df0c4, 1)).not.toBe(base)
    expect(portraitKey(2, 0xff6b4a, 0)).not.toBe(base)
  })
  it('takes a body there is none of as the first one, and no paint as plain', () => {
    expect(portraitKey(99, 0xffffff)).toBe(portraitKey(0, 0xffffff, 0))
    expect(portraitKey(-1, 0xffffff, NaN)).toBe(portraitKey(0, 0xffffff, 0))
  })
})
