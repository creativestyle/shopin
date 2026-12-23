import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The theme's colours by name, from globals.css
const THEME: Record<string, string> = Object.fromEntries(
  [
    ...readFileSync(join(__dirname, '../app/globals.css'), 'utf8').matchAll(
      /--color-([\w-]+):\s*(#[0-9a-f]{6});/gi
    ),
  ].map(([, name, hex]) => [name, hex])
)

// WCAG 2.2 relative luminance and contrast ratio
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(THEME[a]), luminance(THEME[b])].sort(
    (x, y) => y - x
  )
  return (light + 0.05) / (dark + 0.05)
}

// The page, and the grey cards and fields text and controls sit on
const SURFACES = ['white', 'gray-50', 'gray-100']

describe('theme contrast', () => {
  it.each(
    ['gray-500', 'red-600', 'error'].flatMap((text) =>
      SURFACES.map((surface) => [text, surface])
    )
  )('%s text on %s meets 4.5:1', (text, surface) => {
    expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5)
  })

  it.each(SURFACES)(
    'a gray-400 edge of a control on %s meets 3:1',
    (surface) => {
      expect(contrast('gray-400', surface)).toBeGreaterThanOrEqual(3)
    }
  )

  it.each(['primary', 'success', 'info'])(
    'white text on a %s card meets 4.5:1',
    (scheme) => {
      expect(contrast('white', scheme)).toBeGreaterThanOrEqual(4.5)
    }
  )
})
