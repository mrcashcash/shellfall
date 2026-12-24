import { describe, expect, it } from 'vitest'
import { hiddenBy } from '../src/client/scene/show/sight'

const flat = () => 10
/** a ridge 40 high across x = 50 */
const ridge = (x: number) => (Math.abs(x - 50) < 6 ? 40 : 10)

describe('hiddenBy: whether the ground stands between the camera and a tank', () => {
  it('is clear over flat ground', () => {
    expect(hiddenBy(flat, { x: 0, y: 40, z: 0 }, { x: 100, y: 12, z: 0 })).toBe(false)
  })
  it('is hidden when a ridge crosses the line of sight', () => {
    expect(hiddenBy(ridge, { x: 0, y: 20, z: 0 }, { x: 100, y: 12, z: 0 })).toBe(true)
  })
  it('is clear when the camera looks over the ridge', () => {
    expect(hiddenBy(ridge, { x: 0, y: 140, z: 0 }, { x: 100, y: 12, z: 0 })).toBe(false)
  })
  it('does not count a low lip of ground that only grazes the line of sight', () => {
    const lip = (x: number) => (Math.abs(x - 80) < 3 ? 14.5 : 10)
    // the line passes about half a unit under the top of the lip
    expect(hiddenBy(lip, { x: 0, y: 20, z: 0 }, { x: 100, y: 12.5, z: 0 })).toBe(false)
  })
  it('does not count the ground the tank itself stands on', () => {
    expect(hiddenBy(flat, { x: 0, y: 11, z: 0 }, { x: 100, y: 10.5, z: 0 })).toBe(false)
  })
})
