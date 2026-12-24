import { mapSketch } from '../../shared/mapSketch'
import type { MapId } from '../../shared/types'

const SIZE = 64
const made = new Map<MapId, string>()
/** colours up the slope: shore, grass, high grass, rock, snow */
const BANDS: [number, [number, number, number]][] = [[0, [196, 178, 128]], [0.08, [96, 140, 72]], [0.45, [74, 112, 62]], [0.7, [122, 116, 108]], [0.92, [236, 238, 240]]]
const SEA: [number, number, number] = [38, 92, 128]

function colour(share: number): [number, number, number] {
  let i = 0
  while (i < BANDS.length - 2 && share >= BANDS[i + 1][0]) i++
  const [a, ca] = BANDS[i], [b, cb] = BANDS[i + 1]
  const k = Math.min(1, Math.max(0, (share - a) / (b - a)))
  return [ca[0] + (cb[0] - ca[0]) * k, ca[1] + (cb[1] - ca[1]) * k, ca[2] + (cb[2] - ca[2]) * k]
}

/** A small top-down picture of a kind of map, as a data URL: sea, shore, grass, rock and snow, lit from the north-west. Empty if it cannot be drawn. */
export function mapThumb(map: MapId): string {
  const had = made.get(map)
  if (had !== undefined) return had
  let url = ''
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SIZE
    const ctx = canvas.getContext('2d')!, img = ctx.createImageData(SIZE, SIZE), h = mapSketch(map, SIZE)
    for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
      const i = z * SIZE + x, here = h[i]
      // light from the north-west: ground that rises toward it is in shade, ground that falls away is lit
      const lit = here === 0 ? 1 : Math.min(1.35, Math.max(0.6, 1 + (here - h[Math.max(0, z - 1) * SIZE + Math.max(0, x - 1)]) / 26))
      const c = here === 0 ? SEA : colour(here / 255)
      img.data[i * 4] = c[0] * lit; img.data[i * 4 + 1] = c[1] * lit; img.data[i * 4 + 2] = c[2] * lit; img.data[i * 4 + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
    url = canvas.toDataURL('image/png')
  } catch { url = '' }
  made.set(map, url)
  return url
}
