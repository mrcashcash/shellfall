import { describe, expect, it } from 'vitest'
import page from '../index.html?raw'

const manifestText = Object.values(import.meta.glob('../public/*.webmanifest', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0]
const pictures = Object.keys(import.meta.glob('../public/**/*.{png,svg,webp,jpg}')).map(p => p.replace('../public', ''))

describe('what a browser and a chat app learn about the game from its page', () => {
  it('has an icon for the tab and one for a phone home screen', () => {
    expect(page).toMatch(/<link rel="icon" href="\/icon\.svg"/)
    expect(page).toMatch(/<link rel="apple-touch-icon" href="\/icon-180\.png"/)
    expect(pictures).toContain('/icon.svg')
    expect(pictures).toContain('/icon-180.png')
  })
  it('gives a shared link a title, a line about the game and a picture', () => {
    expect(page).toMatch(/<meta property="og:title" content="Shellfall"/)
    expect(page).toMatch(/<meta property="og:description" content="[^"]{40,}"/)
    expect(page).toMatch(/<meta property="og:image" content="\/share\.jpg"/)
    expect(page).toMatch(/<meta name="twitter:card" content="summary_large_image"/)
    expect(pictures).toContain('/share.jpg')
  })
  it('can be put on a home screen: a manifest that opens the game full screen with icons that exist', () => {
    expect(page).toMatch(/<link rel="manifest" href="\/manifest\.webmanifest"/)
    const m = JSON.parse(manifestText) as { name: string; short_name: string; start_url: string; display: string; background_color: string; icons: { src: string; sizes: string; purpose?: string }[] }
    expect(m.name).toBe('Shellfall')
    expect(m.start_url).toBe('/')
    expect(m.display).toBe('standalone')
    expect(m.icons.map(i => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
    for (const i of m.icons) expect(pictures, i.src).toContain(i.src)
    expect(m.icons.some(i => i.purpose === 'maskable')).toBe(true)
  })
})
