/**
 * The page-level accessibility check: axe's WCAG 2.2 A and AA rules on the
 * page as a shopper sees it, menus and dialogs open included. And what axe
 * cannot judge: the focus indicator a keyboard user sees, measured in the browser.
 */

import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page } from '@playwright/test'

/** axe's tags for the WCAG 2.0, 2.1 and 2.2 A and AA rules. */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Rules the check leaves out, by axe rule id, each with its reason. The one place for them. */
const EXCLUDED_RULES: Record<string, string> = {}

/** Elements the check leaves out, by CSS selector, each with its reason. The one place for them. */
const EXCLUDED_ELEMENTS: Record<string, string> = {}

/** Waits until every finite animation and transition has finished: contrast read mid-fade is wrong. */
async function waitForAnimations(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect?.getComputedTiming().iterations !== Infinity
        )
        .map((animation) => animation.finished.catch(() => undefined))
    )
  )
}

/** Checks the page as it is now breaks no WCAG 2.2 A or AA rule; lists each violation with its elements. */
export async function expectNoAccessibilityViolations(page: Page) {
  await waitForAnimations(page)
  let builder = new AxeBuilder({ page })
    .withTags(WCAG_22_AA)
    .disableRules(Object.keys(EXCLUDED_RULES))
  for (const selector of Object.keys(EXCLUDED_ELEMENTS)) {
    builder = builder.exclude(selector)
  }
  const { violations } = await builder.analyze()

  expect(
    violations.map((violation) => ({
      rule: violation.id,
      impact: violation.impact,
      help: violation.help,
      elements: violation.nodes.map((node) => node.target.join(' ')),
    })),
    'WCAG 2.2 A and AA violations'
  ).toEqual([])
}

/** Moves keyboard focus onto `control` with Tab from the element before it, as a keyboard user reaches it. */
export async function tabTo(control: Locator) {
  // Focus scrolls the control into view: an accordion still opening would leave it out of view
  await waitForAnimations(control.page())
  await control.focus()
  await control.page().keyboard.press('Shift+Tab')
  await control.page().keyboard.press('Tab')
  await expect(control).toBeFocused()
}

/** How a keyboard user is on a control: it has focus, the list that has focus points at it, or the pointer is on it. */
type Reach = 'focus' | 'activeDescendant' | 'pointer'

/** A point on one side of a ring, and a point on each band beside it, in CSS pixels of the viewport. */
interface RingSample {
  side: string
  ring: [number, number]
  inside: [number, number]
  outside: [number, number]
}

/**
 * Reads the focus ring a keyboard user sees on `element` from computed styles (the outline of the element, of its
 * ::after, or of the frame around a focused field) and checks it keeps the shared style's terms: what breaks them, and
 * where on the screen to read each side of the ring and the bands beside it. Runs in the browser.
 */
function readFocusRing(
  element: Element,
  { reach }: { reach: Reach }
): { problems: string[]; samples: RingSample[] } {
  const problems: string[] = []
  const px = (value: string) => parseFloat(value) || 0
  const describe = (node: Element) =>
    `<${node.tagName.toLowerCase()}${node.id ? ` id="${node.id}"` : ''}${
      node.getAttribute('data-slot')
        ? ` data-slot="${node.getAttribute('data-slot')}"`
        : ''
    }>`
  const opaque = (colour: string) => {
    const canvas = document.createElement('canvas').getContext('2d')
    if (!canvas) {
      return false
    }
    canvas.fillStyle = colour
    canvas.fillRect(0, 0, 1, 1)
    return canvas.getImageData(0, 0, 1, 1).data[3] === 255
  }
  // Forced colours drop box-shadows: an outset ring then lies on the forced canvas alone
  const forced = matchMedia('(forced-colors: active)').matches

  const focused = document.activeElement
  if (reach !== 'pointer' && !focused?.matches(':focus-visible')) {
    problems.push('focus does not match :focus-visible')
  }

  // The ring: the element's outline, its ::after's, or, for a field without a frame of its own, the frame's
  const drawsRing = (style: CSSStyleDeclaration) =>
    style.outlineStyle !== 'none' && px(style.outlineWidth) > 0
  let host: Element | null = element
  let pseudo: '::after' | undefined
  if (!drawsRing(getComputedStyle(element))) {
    if (drawsRing(getComputedStyle(element, '::after'))) {
      pseudo = '::after'
    } else {
      host = element.parentElement
      for (let depth = 1; host && !drawsRing(getComputedStyle(host)); depth++) {
        host = depth < 3 ? host.parentElement : null
      }
    }
  }
  if (!host) {
    return {
      problems: [
        ...problems,
        'no ring: no outline on the element, its ::after or the 3 elements around it',
      ],
      samples: [],
    }
  }

  // Mid-transition a ring can pass for a moment (a halo still translucent): judge it once it settled
  const settling = [element, host].some((node) =>
    node
      .getAnimations()
      .some(
        (animation) =>
          animation.playState === 'running' &&
          animation.effect?.getComputedTiming().iterations !== Infinity
      )
  )
  if (settling) {
    return {
      problems: [
        ...problems,
        'the ring is still changing: a transition runs on it',
      ],
      samples: [],
    }
  }

  const ring = getComputedStyle(host, pseudo)
  const hostStyle = getComputedStyle(host)
  const width = px(ring.outlineWidth)
  const offset = px(ring.outlineOffset)
  const border = pseudo ? 0 : px(hostStyle.borderTopWidth)
  // An inset ring off the edge covers less than an outline: it needs 3px for the area of a 2px one (WCAG 2.4.13)
  const minWidth = offset < 0 && -offset - width > 0 ? 3 : 2
  if (ring.outlineStyle !== 'solid') {
    problems.push(`ring is ${ring.outlineStyle}, not solid`)
  }
  if (width < minWidth) {
    problems.push(`ring is ${width}px wide, under ${minWidth}px`)
  }
  // In forced colours the browser picks the colour: the screen check judges it
  if (!forced && !opaque(ring.outlineColor)) {
    problems.push(`ring colour ${ring.outlineColor} is not opaque`)
  }

  // The halo: a solid box-shadow band on both sides of the ring, the light colour of the two-colour indicator
  const halo = (
    ring.boxShadow === 'none' ? [] : ring.boxShadow.split(/,(?![^(]*\))/)
  )
    .map((shadow) => {
      const value = shadow.trim()
      const colour = /^[a-z-]+\([^)]*\)|^\S+/i.exec(value)?.[0] ?? ''
      const [x = 0, y = 0, blur = 0, spread = 0] = value
        .slice(colour.length)
        .replace('inset', '')
        .trim()
        .split(/\s+/)
        .map(px)
      return {
        inset: /\binset\b/.test(value),
        solid: opaque(colour),
        spread: x || y || blur ? 0 : spread,
      }
    })
    .filter(
      (shadow) =>
        shadow.inset === offset < 0 && shadow.solid && shadow.spread > 0
    )
    .sort((a, b) => b.spread - a.spread)[0]
  const spread = halo?.spread ?? 0
  if (!forced) {
    const needed = offset >= 0 ? offset + width + 2 : -offset + 2 - border
    if (spread < needed) {
      problems.push(
        `no halo on both sides of the ring: a solid ${offset >= 0 ? '' : 'inset '}box-shadow of ${needed}px, not ${spread}px`
      )
    }
  }

  let opacity = pseudo ? parseFloat(ring.opacity) : 1
  for (let node: Element | null = host; node; node = node.parentElement) {
    opacity *= parseFloat(getComputedStyle(node).opacity)
  }
  if (opacity < 0.99) {
    problems.push(`drawn at ${Math.round(opacity * 100)}% opacity`)
  }
  if (hostStyle.visibility !== 'visible') {
    problems.push(`drawn on an element that is ${hostStyle.visibility}`)
  }

  // Cut off: the ring's outer edge must lie inside every container that clips its overflow
  const extent = offset >= 0 ? Math.max(offset + width, spread) : 0
  const box = host.getBoundingClientRect()
  for (
    let node = host.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const style = getComputedStyle(node)
    const frame = node.getBoundingClientRect()
    const left = frame.left + node.clientLeft
    const top = frame.top + node.clientTop
    const cutX =
      style.overflowX !== 'visible' &&
      (box.left - extent < left - 0.5 ||
        box.right + extent > left + node.clientWidth + 0.5)
    const cutY =
      style.overflowY !== 'visible' &&
      (box.top - extent < top - 0.5 ||
        box.bottom + extent > top + node.clientHeight + 0.5)
    if (cutX || cutY) {
      problems.push(`cut off by ${describe(node)}, which clips its overflow`)
    }
  }

  // Where to read each side: the middle of the ring, and of the band inside and outside it (outward distances)
  const edge = pseudo
    ? {
        left: box.left + px(hostStyle.borderLeftWidth),
        top: box.top + px(hostStyle.borderTopWidth),
        right: box.right - px(hostStyle.borderRightWidth),
        bottom: box.bottom - px(hostStyle.borderBottomWidth),
      }
    : box
  const ringAt = offset + width / 2
  const insideAt =
    offset >= 0
      ? offset > 0
        ? offset / 2
        : -1
      : border + spread > -offset
        ? -(-offset + border + spread) / 2
        : offset - 1
  const outsideAt =
    offset >= 0
      ? spread > offset + width
        ? (offset + width + spread) / 2
        : offset + width + 1
      : -offset - width > 0
        ? -(-offset - width) / 2
        : 1
  // Five points along each side, clear of the corners and an inset ring's other sides: a partly covered ring fails
  const boxWidth = edge.right - edge.left
  const boxHeight = edge.bottom - edge.top
  const radius = Math.min(
    Math.max(
      px(ring.borderTopLeftRadius),
      px(ring.borderTopRightRadius),
      px(ring.borderBottomLeftRadius),
      px(ring.borderBottomRightRadius)
    ),
    boxWidth / 2,
    boxHeight / 2
  )
  const clear =
    Math.max(radius, offset < 0 ? Math.max(-offset, border + spread) : 0) + 1
  const along = (from: number, to: number) => {
    const start = from + clear
    const length = to - clear - start
    return length < 4
      ? [(from + to) / 2]
      : [0.1, 0.3, 0.5, 0.7, 0.9].map((share) => start + share * length)
  }
  const sides = {
    top: along(edge.left, edge.right).map(
      (x) =>
        (at: number): [number, number] => [x, edge.top - at]
    ),
    bottom: along(edge.left, edge.right).map(
      (x) =>
        (at: number): [number, number] => [x, edge.bottom + at]
    ),
    left: along(edge.top, edge.bottom).map(
      (y) =>
        (at: number): [number, number] => [edge.left - at, y]
    ),
    right: along(edge.top, edge.bottom).map(
      (y) =>
        (at: number): [number, number] => [edge.right + at, y]
    ),
  }
  // Only a control larger than the screen on that axis may have its ring run off it there
  const offScreen = ([x, y]: [number, number]) =>
    ((x < 0 || x >= innerWidth) && box.width < innerWidth) ||
    ((y < 0 || y >= innerHeight) && box.height < innerHeight)
  const onScreen = ([x, y]: [number, number]) =>
    x >= 0 && y >= 0 && x < innerWidth && y < innerHeight
  const samples: RingSample[] = []
  for (const [side, points] of Object.entries(sides)) {
    if (points.some((at) => offScreen(at(ringAt)))) {
      problems.push(`the ring's ${side} side runs off screen`)
    }
    for (const at of points.filter((point) => onScreen(point(ringAt)))) {
      samples.push({
        side,
        ring: at(ringAt),
        inside: at(insideAt),
        outside: at(outsideAt),
      })
    }
  }
  return { problems, samples }
}

/** The colours of the screenshot `png` (the viewport) at `points` in CSS pixels, as RGBA. Runs in the browser. */
async function readPixels({
  png,
  points,
}: {
  png: string
  points: [number, number][]
}): Promise<number[][]> {
  const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
  const bitmap = await createImageBitmap(
    new Blob([bytes], { type: 'image/png' })
  )
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')
  if (!context) {
    return []
  }
  context.drawImage(bitmap, 0, 0)
  const scale = bitmap.width / innerWidth
  return points.map(([x, y]) =>
    Array.from(
      context.getImageData(Math.floor(x * scale), Math.floor(y * scale), 1, 1)
        .data
    )
  )
}

/** The WCAG contrast ratio of two sRGB colours, as channels 0 to 255. */
function contrast(a: number[], b: number[]) {
  const luminance = ([r = 0, g = 0, b = 0]: number[]) => {
    const linear = (value: number) =>
      value / 255 <= 0.04045
        ? value / 255 / 12.92
        : ((value / 255 + 0.055) / 1.055) ** 2.4
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  }
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/**
 * What keeps a keyboard user from seeing the focus ring on `control`; none when nothing does. The terms from the
 * computed styles, then the screen: on each side the ring has 3:1 against the band inside and outside it, as drawn,
 * whatever lies under or over it.
 */
async function focusRingProblems(
  control: Locator,
  reach: Reach
): Promise<string[]> {
  const { problems, samples } = await control.evaluate(readFocusRing, {
    reach,
  })
  if (problems.length) {
    return problems
  }
  const page = control.page()
  const screenshot = await page.screenshot({ scale: 'device' })
  const colours = await page.evaluate(readPixels, {
    png: screenshot.toString('base64'),
    points: samples.flatMap(({ ring, inside, outside }) => [
      ring,
      inside,
      outside,
    ]),
  })
  const css = (colour: number[] = []) => `rgb(${colour.slice(0, 3).join(' ')})`
  return samples.flatMap(({ side }, index) => {
    const [ring = [], inside = [], outside = []] = colours.slice(
      index * 3,
      index * 3 + 3
    )
    return (
      [
        ['inside', inside],
        ['outside', outside],
      ] as const
    )
      .map(([band, colour]) => [band, colour, contrast(ring, colour)] as const)
      .filter(([, , ratio]) => ratio < 3)
      .map(
        ([band, colour, ratio]) =>
          `${side} side: ring ${css(ring)} against ${css(colour)} ${band} it: ${ratio.toFixed(2)}:1, under 3:1`
      )
  })
}

async function expectFocusRing(control: Locator, reach: Reach) {
  if (reach === 'activeDescendant') {
    await expect(control.page().locator(':focus')).toHaveAttribute(
      'aria-activedescendant',
      (await control.getAttribute('id')) ?? ''
    )
  } else {
    await expect(control).toBeFocused()
  }
  await expect
    .poll(() => focusRingProblems(control, reach), {
      message: `what keeps the focus ring of ${control} from showing`,
    })
    .toEqual([])
}

/**
 * Checks the focused `control` shows the focus ring a keyboard user sees (WCAG 2.4.7, 1.4.11, 2.4.13): solid, 2 px
 * wide around the control or 3 px inside its edge, with a halo, opaque, not cut off by a container or the screen, and
 * on the screen 3:1 against the bands on both sides of it. A control larger than the screen may have sides of its
 * ring off it.
 */
export async function expectVisibleFocusIndicator(control: Locator) {
  await expectFocusRing(control, 'focus')
}

/** Checks the option a focused list points at (aria-activedescendant) shows the focus ring, as expectVisibleFocusIndicator() does. */
export async function expectVisibleActiveOption(option: Locator) {
  await expectFocusRing(option, 'activeDescendant')
}

/** Checks the option under the pointer, which the menu or list focused, shows the same ring as one reached by keyboard. */
export async function expectVisibleHighlight(option: Locator) {
  await expectFocusRing(option, 'pointer')
}
