/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const LOADER = readFileSync(
  join(__dirname, '../../../public/loader.svg'),
  'utf8'
)

describe('the loading spinner', () => {
  it('turns its arc with an SVG animation, which reduced motion leaves running on purpose', () => {
    expect(LOADER).toMatch(
      /<animateTransform\b[^>]*\btype="rotate"[^>]*\brepeatCount="indefinite"/
    )
  })
})
