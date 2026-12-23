/**
 * The contrast the page-level check measures beyond axe: colours composited as
 * the browser paints them, WCAG's ratio, and when an edge or a placeholder
 * fails.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  composite,
  contrastRatio,
  edgeContrast,
  edgeViolations,
  painted,
  placeholderContrast,
  placeholderViolations,
  type Layer,
  type Rgba,
} from './a11y'

const WHITE: Rgba = [255, 255, 255, 1]
const BLACK: Rgba = [0, 0, 0, 1]
const NONE: Rgba = [0, 0, 0, 0]
const GRAY_100: Rgba = [243, 244, 246, 1]
const GRAY_300: Rgba = [209, 213, 219, 1]
// Tailwind's own gray-500: 4.83:1 on white, 4.39:1 on gray-100
const MID_GREY: Rgba = [107, 114, 128, 1]

/** An element's background, at `opacity`, with or without a background image. */
const layer = (background: Rgba, opacity = 1, image = false): Layer => ({
  background,
  opacity,
  image,
})
/** A ratio to two decimals, as the check prints it. */
const ratio = (value: number | undefined) => Number(value?.toFixed(2))

test('WCAG ratios: black on white is 21:1, a colour on itself 1:1', () => {
  assert.equal(contrastRatio(BLACK, WHITE), 21)
  assert.equal(contrastRatio(WHITE, BLACK), 21)
  assert.equal(contrastRatio(MID_GREY, MID_GREY), 1)
  assert.equal(ratio(contrastRatio(MID_GREY, WHITE)), 4.83)
  assert.equal(ratio(contrastRatio(MID_GREY, GRAY_100)), 4.39)
})

test('a translucent colour mixes with what is under it', () => {
  assert.deepEqual(composite([0, 0, 0, 0.5], WHITE), [127.5, 127.5, 127.5, 1])
  assert.deepEqual(composite(NONE, GRAY_100), GRAY_100)
  assert.deepEqual(composite(NONE, NONE), NONE)
})

test('a colour shows over the first opaque background around it', () => {
  assert.deepEqual(
    painted(MID_GREY, [layer(NONE), layer(GRAY_100), layer(WHITE)]),
    MID_GREY
  )
  assert.deepEqual(painted(NONE, [layer(NONE), layer(GRAY_100)]), GRAY_100)
  assert.deepEqual(painted(NONE, []), WHITE)
})

test('an element at half opacity fades its content into what is behind it', () => {
  assert.deepEqual(
    painted(BLACK, [layer(NONE, 0.5), layer(WHITE)]),
    [127.5, 127.5, 127.5, 1]
  )
})

test('a background image under a translucent colour leaves it unknown', () => {
  assert.equal(painted(NONE, [layer(NONE), layer(NONE, 1, true)]), undefined)
  assert.deepEqual(
    painted(NONE, [layer(WHITE), layer(NONE, 1, true)]),
    WHITE,
    'an opaque background hides the image'
  )
})

test('an edge is measured by its border, or its fill where that stands out more', () => {
  assert.equal(
    ratio(
      edgeContrast({ layers: [layer(WHITE), layer(WHITE)], border: GRAY_300 })
    ),
    1.47
  )
  assert.equal(
    ratio(
      edgeContrast({ layers: [layer(BLACK), layer(WHITE)], border: GRAY_300 })
    ),
    21
  )
})

test('a border in its fill colour draws no outline to measure', () => {
  assert.equal(
    edgeContrast({ layers: [layer(WHITE), layer(GRAY_100)], border: WHITE }),
    undefined
  )
})

test('an edge below 3:1 fails, one of 3:1 or more passes', () => {
  const edge = (border: Rgba) => ({
    target: 'input "Email"',
    layers: [layer(WHITE), layer(WHITE)],
    border,
  })
  assert.deepEqual(edgeViolations([edge(GRAY_300)], 'at rest'), [
    {
      rule: 'boundary-contrast (at rest)',
      impact: 'serious',
      help: 'Edges of fields and outlined buttons must have a contrast of at least 3:1 against their surroundings',
      elements: ['input "Email": 1.47:1'],
    },
  ])
  // #949494 is 3.03:1 on white
  assert.deepEqual(edgeViolations([edge([148, 148, 148, 1])], 'hover'), [])
})

test('a placeholder needs 4.5:1 on its field, 3:1 in large text, and none while hidden', () => {
  const placeholder = (colour: Rgba, large = false) => ({
    target: 'input "Search"',
    layers: [layer(NONE), layer(GRAY_100)],
    placeholder: colour,
    large,
  })
  assert.equal(ratio(placeholderContrast(placeholder(MID_GREY))), 4.39)
  assert.deepEqual(placeholderViolations([placeholder(MID_GREY)], 'focus'), [
    {
      rule: 'placeholder-contrast (focus)',
      impact: 'serious',
      help: 'Placeholders must have a contrast of at least 4.5:1 (3:1 in large text) on their field',
      elements: ['input "Search": 4.39:1'],
    },
  ])
  assert.deepEqual(
    placeholderViolations([placeholder(MID_GREY, true)], 'focus'),
    []
  )
  assert.deepEqual(placeholderViolations([placeholder(NONE)], 'at rest'), [])
})
