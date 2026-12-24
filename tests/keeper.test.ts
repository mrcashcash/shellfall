import { describe, expect, it } from 'vitest'
import { isKeeper } from '../src/server/keeper'

const KEY = 'a-long-secret-made-for-this-test-only'

describe('the keeper key', () => {
  it('lets in the right key and nothing else', async () => {
    expect(await isKeeper(KEY, `Bearer ${KEY}`)).toBe(true)
    for (const bad of [null, '', KEY, 'Bearer ', `Bearer ${KEY}x`, `Bearer ${KEY.slice(1)}`, `bearer ${KEY.toUpperCase()}`]) expect(await isKeeper(KEY, bad)).toBe(false)
  })
  it('is shut to everyone when no key is set, or one too short to be safe', async () => {
    for (const key of [undefined, '', 'short']) {
      expect(await isKeeper(key, `Bearer ${key}`)).toBe(false)
      expect(await isKeeper(key, 'Bearer ')).toBe(false)
    }
  })
})
