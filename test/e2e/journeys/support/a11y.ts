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

/**
 * What keeps a keyboard user from seeing the focus indicator of `element`, which has focus; none when nothing does.
 * Runs in the browser: reads the ring from computed styles (the outline of the element, of its ::after, or of the
 * frame around a focused field) and the colours on both sides of it, and the containers that could cut it off.
 */
function focusIndicatorProblems(element: Element): string[] {
  type Rgba = [number, number, number, number]
  const problems: string[] = []
  const px = (value: string) => parseFloat(value) || 0
  const describe = (node: Element) =>
    `<${node.tagName.toLowerCase()}${node.id ? ` id="${node.id}"` : ''}${
      node.getAttribute('data-slot')
        ? ` data-slot="${node.getAttribute('data-slot')}"`
        : ''
    }>`

  // The canvas turns any computed colour syntax into sRGB channels
  const canvas = document.createElement('canvas').getContext('2d', {
    willReadFrequently: true,
  })
  const toRgba = (colour: string): Rgba => {
    if (!canvas) {
      return [0, 0, 0, 0]
    }
    canvas.clearRect(0, 0, 1, 1)
    canvas.fillStyle = colour
    canvas.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data
    return [r, g, b, a / 255]
  }
  const over = (top: Rgba, below: Rgba): Rgba => {
    const alpha = top[3] + below[3] * (1 - top[3])
    const channel = (i: number) =>
      alpha && (top[i] * top[3] + below[i] * below[3] * (1 - top[3])) / alpha
    return [channel(0), channel(1), channel(2), alpha]
  }
  const luminance = ([r, g, b]: Rgba) => {
    const linear = (value: number) =>
      value / 255 <= 0.04045
        ? value / 255 / 12.92
        : ((value / 255 + 0.055) / 1.055) ** 2.4
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  }
  const contrast = (a: Rgba, b: Rgba) => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (light + 0.05) / (dark + 0.05)
  }
  const css = (colour: Rgba) =>
    `rgb(${colour.slice(0, 3).map(Math.round).join(' ')}${colour[3] < 1 ? ` / ${colour[3].toFixed(2)}` : ''})`
  /** The colour at `node` and behind it: the backgrounds from there up, laid over white. */
  const backdrop = (node: Element | null): Rgba => {
    const layers: Rgba[] = []
    for (let current = node; current; current = current.parentElement) {
      const layer = toRgba(getComputedStyle(current).backgroundColor)
      layers.push(layer)
      if (layer[3] >= 1) {
        break
      }
    }
    return layers.reduceRight<Rgba>(
      (below, layer) => over(layer, below),
      [255, 255, 255, 1]
    )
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
  if (!element.matches(':focus-visible')) {
    problems.push('focus does not match :focus-visible')
  }
  if (!host) {
    return [
      ...problems,
      'no ring: no outline on the element, its ::after or the 3 elements around it',
    ]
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
    return [...problems, 'the ring is still changing: a transition runs on it']
  }

  const ring = getComputedStyle(host, pseudo)
  const hostStyle = getComputedStyle(host)
  const width = px(ring.outlineWidth)
  const offset = px(ring.outlineOffset)
  const ringColour = toRgba(ring.outlineColor)
  if (ring.outlineStyle !== 'solid') {
    problems.push(`ring is ${ring.outlineStyle}, not solid`)
  }
  if (width < 2) {
    problems.push(`ring is ${width}px wide, under 2px`)
  }
  if (ringColour[3] < 1) {
    problems.push(`ring colour ${css(ringColour)} is not opaque`)
  }

  // The halo: a solid box-shadow band under the ring, the light colour of a two-colour indicator
  const shadows =
    ring.boxShadow === 'none'
      ? []
      : ring.boxShadow.split(/,(?![^(]*\))/).map((shadow) => {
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
            colour: toRgba(colour),
            spread: x || y || blur ? 0 : spread,
          }
        })
  const halo = shadows
    .filter(
      (shadow) =>
        shadow.inset === offset < 0 &&
        shadow.spread > 0 &&
        shadow.colour[3] >= 1
    )
    .sort((a, b) => b.spread - a.spread)[0]
  const spread = halo?.spread ?? 0
  const behind = backdrop(host.parentElement)
  const fill = backdrop(host)
  const border = pseudo ? 0 : px(hostStyle.borderTopWidth)
  const borderColour = over(toRgba(hostStyle.borderTopColor), fill)

  // The colours on both sides of the ring, from its geometry
  let inside: Rgba
  let outside: Rgba
  if (offset >= 0) {
    inside =
      offset === 0
        ? border
          ? borderColour
          : fill
        : halo && spread >= offset
          ? halo.colour
          : behind
    outside = halo && spread > offset + width ? halo.colour : behind
    const standsOut = Math.max(
      contrast(ringColour, behind),
      halo ? contrast(halo.colour, behind) : 0
    )
    if (standsOut < 3) {
      problems.push(
        `ring and halo against the background ${css(behind)}: ${standsOut.toFixed(2)}:1, under 3:1`
      )
    }
  } else {
    // An inset ring lies -offset - width to -offset inside the element's edge
    const near = -offset - width
    outside =
      near <= 0
        ? behind
        : near <= border
          ? borderColour
          : halo && border + spread >= near
            ? halo.colour
            : fill
    inside = halo && border + spread > -offset ? halo.colour : fill
  }
  for (const [side, colour] of [
    ['inside', inside],
    ['outside', outside],
  ] as const) {
    const ratio = contrast(ringColour, colour)
    if (ratio < 3) {
      problems.push(
        `ring ${css(ringColour)} against ${css(colour)} ${side} it: ${ratio.toFixed(2)}:1, under 3:1`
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
    const clipsX = style.overflowX !== 'visible'
    const clipsY = style.overflowY !== 'visible'
    const frame = node.getBoundingClientRect()
    const left = frame.left + node.clientLeft
    const top = frame.top + node.clientTop
    const cutX =
      clipsX &&
      (box.left - extent < left - 0.5 ||
        box.right + extent > left + node.clientWidth + 0.5)
    const cutY =
      clipsY &&
      (box.top - extent < top - 0.5 ||
        box.bottom + extent > top + node.clientHeight + 0.5)
    if (cutX || cutY) {
      problems.push(`cut off by ${describe(node)}, which clips its overflow`)
    }
  }

  const target = element.getBoundingClientRect()
  if (
    target.bottom <= 0 ||
    target.right <= 0 ||
    target.top >= innerHeight ||
    target.left >= innerWidth
  ) {
    problems.push('off screen')
  } else {
    const hit = document.elementFromPoint(
      Math.min(Math.max(target.left + target.width / 2, 0), innerWidth - 1),
      Math.min(Math.max(target.top + target.height / 2, 0), innerHeight - 1)
    )
    if (hit && !element.contains(hit) && !hit.contains(element)) {
      problems.push(`covered by ${describe(hit)}`)
    }
  }
  return problems
}

/**
 * Checks the focused `control` shows a focus indicator a keyboard user sees (WCAG 2.4.7, 1.4.11, 2.4.13): a solid ring
 * at least 2 px wide, 3:1 against the colours on both sides of it and against the background, fully opaque, on screen
 * and not cut off by a container that clips its overflow.
 */
export async function expectVisibleFocusIndicator(control: Locator) {
  await expect(control).toBeFocused()
  await expect
    .poll(() => control.evaluate(focusIndicatorProblems), {
      message: `what keeps the focus indicator of ${control} from showing`,
    })
    .toEqual([])
}
