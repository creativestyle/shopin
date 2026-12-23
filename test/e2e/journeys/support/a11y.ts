/**
 * The page-level accessibility check: axe's WCAG 2.2 A and AA rules on the
 * page as a shopper sees it, menus and dialogs open included, and the contrast
 * axe does not measure: placeholders, and the edges of fields and outlined
 * buttons. Controls are checked at rest and hovered (where the device can
 * hover, axe's text contrast included), placeholders also in a focused field.
 */

import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

/** axe's tags for the WCAG 2.0, 2.1 and 2.2 A and AA rules. */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Rules the check leaves out, by axe rule id, each with its reason. The one place for them. */
const EXCLUDED_RULES: Record<string, string> = {}

/** Elements the check leaves out, by CSS selector, each with its reason. The one place for them. */
const EXCLUDED_ELEMENTS: Record<string, string> = {}

/** Fields: their border, or the border of a frame around them, shows where to type or pick. */
const FIELDS = [
  'input:not([type="hidden"], [type="range"], [type="color"], [type="file"], [type="image"], [type="submit"], [type="button"], [type="reset"])',
  'textarea',
  'select',
  '[role="combobox"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="textbox"]',
  '[role="searchbox"]',
].join(', ')

/** Buttons and links: their edge is checked where they draw an outline. */
const BUTTONS =
  'button, [role="button"], a[href], input[type="submit"], input[type="button"], input[type="reset"]'

/** The hover pass hovers every control a pointer can rest on, and the frames around fields. */
const HOVERED = `${FIELDS}, ${BUTTONS}, label, summary, [role="tab"], [role="option"], [role="menuitem"], [data-a11y-frame]`

/** WCAG 2.2 minimum contrast ratios: 1.4.3 for text and placeholders, 1.4.11 for the edges of controls. */
export const MIN_CONTRAST = { text: 4.5, largeText: 3, boundary: 3 }

/** A colour: sRGB channels from 0 to 255, then its alpha from 0 to 1. */
export type Rgba = readonly [number, number, number, number]

/** An element a colour is painted in, or one around it: its background and opacity. */
export interface Layer {
  background: Rgba
  /** A background image or gradient: what shows through it is unknown. */
  image: boolean
  opacity: number
}

/** A control's edge as the page draws it: the element with the border, then every element around it. */
export interface EdgeReading {
  target: string
  layers: Layer[]
  border: Rgba
}

/** A field's placeholder as the page draws it: the field, then every element around it. */
export interface PlaceholderReading {
  target: string
  layers: Layer[]
  placeholder: Rgba
  large: boolean
}

interface Violation {
  rule: string
  impact?: string | null
  help: string
  elements: string[]
}

const TRANSPARENT: Rgba = [0, 0, 0, 0]
const WHITE: Rgba = [255, 255, 255, 1]

/** `top` painted over `bottom`. */
export function composite(top: Rgba, bottom: Rgba): Rgba {
  const alpha = top[3] + bottom[3] * (1 - top[3])
  if (alpha === 0) {
    return TRANSPARENT
  }
  const channel = (i: number) =>
    (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / alpha
  return [channel(0), channel(1), channel(2), alpha]
}

/**
 * The colour `colour` shows on screen, painted in the first layer: each
 * layer's background under it, each layer's opacity over it, then the white
 * canvas. Undefined where a background image shows through.
 */
export function painted(
  colour: Rgba,
  layers: readonly Layer[]
): Rgba | undefined {
  let shown = colour
  for (const layer of layers) {
    if (layer.image && shown[3] < 1) {
      return undefined
    }
    const [r, g, b, alpha] = composite(shown, layer.background)
    shown = [r, g, b, alpha * layer.opacity]
  }
  return composite(shown, WHITE)
}

/** The WCAG contrast ratio of two opaque colours, from 1 to 21. */
export function contrastRatio(a: Rgba, b: Rgba): number {
  const luminance = ([r, g, b]: Rgba) => {
    const linear = (channel: number) => {
      const c = channel / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  }
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/**
 * How an edge stands out from what surrounds it: its border's contrast or,
 * when stronger, its fill's. Undefined when the border is the fill's colour,
 * so no outline is drawn, or a background image hides the surroundings.
 */
export function edgeContrast({
  layers,
  border,
}: Pick<EdgeReading, 'layers' | 'border'>): number | undefined {
  const outside = painted(TRANSPARENT, layers.slice(1))
  const fill = painted(TRANSPARENT, layers)
  const line = painted(border, layers)
  if (!outside || !fill || !line || contrastRatio(line, fill) < 1.01) {
    return undefined
  }
  return Math.max(contrastRatio(line, outside), contrastRatio(fill, outside))
}

/** A placeholder's contrast on its field; undefined while it is not drawn or over a background image. */
export function placeholderContrast({
  layers,
  placeholder,
}: Pick<PlaceholderReading, 'layers' | 'placeholder'>): number | undefined {
  const field = painted(TRANSPARENT, layers)
  const text = painted(placeholder, layers)
  if (placeholder[3] === 0 || !field || !text) {
    return undefined
  }
  return contrastRatio(text, field)
}

/** The edges below 3:1, as one violation in `state`. */
export function edgeViolations(
  readings: EdgeReading[],
  state: string
): Violation[] {
  const elements = readings.flatMap((reading) => {
    const ratio = edgeContrast(reading)
    return ratio !== undefined && ratio < MIN_CONTRAST.boundary
      ? [`${reading.target}: ${ratio.toFixed(2)}:1`]
      : []
  })
  return elements.length
    ? [
        {
          rule: `boundary-contrast (${state})`,
          impact: 'serious',
          help: `Edges of fields and outlined buttons must have a contrast of at least ${MIN_CONTRAST.boundary}:1 against their surroundings`,
          elements,
        },
      ]
    : []
}

/** The placeholders below 4.5:1 (3:1 in large text), as one violation in `state`. */
export function placeholderViolations(
  readings: PlaceholderReading[],
  state: string
): Violation[] {
  const elements = readings.flatMap((reading) => {
    const ratio = placeholderContrast(reading)
    const minimum = reading.large ? MIN_CONTRAST.largeText : MIN_CONTRAST.text
    return ratio !== undefined && ratio < minimum
      ? [`${reading.target}: ${ratio.toFixed(2)}:1`]
      : []
  })
  return elements.length
    ? [
        {
          rule: `placeholder-contrast (${state})`,
          impact: 'serious',
          help: `Placeholders must have a contrast of at least ${MIN_CONTRAST.text}:1 (${MIN_CONTRAST.largeText}:1 in large text) on their field`,
          elements,
        },
      ]
    : []
}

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

/** axe's violations of every WCAG 2.2 A and AA rule, or of `rules` only. */
async function axeViolations(
  page: Page,
  rules?: string[]
): Promise<Violation[]> {
  let builder = new AxeBuilder({ page })
  builder = rules
    ? builder.withRules(rules.filter((rule) => !(rule in EXCLUDED_RULES)))
    : builder.withTags(WCAG_22_AA).disableRules(Object.keys(EXCLUDED_RULES))
  for (const selector of Object.keys(EXCLUDED_ELEMENTS)) {
    builder = builder.exclude(selector)
  }
  const { violations } = await builder.analyze()
  return violations.map((violation) => ({
    rule: violation.id,
    impact: violation.impact,
    help: violation.help,
    elements: violation.nodes.map((node) => node.target.join(' ')),
  }))
}

/** axe's text contrast violations on hover, leaving out elements that already fail at rest. */
async function hoverTextViolations(
  page: Page,
  atRest: Violation[]
): Promise<Violation[]> {
  if ('color-contrast' in EXCLUDED_RULES) {
    return []
  }
  const failing = new Set(
    atRest
      .filter(({ rule }) => rule === 'color-contrast')
      .flatMap(({ elements }) => elements)
  )
  return (await axeViolations(page, ['color-contrast'])).flatMap(
    (violation) => {
      const elements = violation.elements.filter(
        (element) => !failing.has(element)
      )
      return elements.length
        ? [{ ...violation, rule: `${violation.rule} (hover)`, elements }]
        : []
    }
  )
}

/**
 * Reads the edges of shown, enabled fields and outlined buttons and the
 * placeholders of shown, enabled fields, outside excluded elements. Marks each
 * frame drawing a field's border with `data-a11y-frame`, so the hover pass
 * hovers it too.
 */
async function readControls(
  page: Page
): Promise<{ edges: EdgeReading[]; placeholders: PlaceholderReading[] }> {
  return page.evaluate(
    ({ fields, buttons, excluded }) => {
      const canvas = document.createElement('canvas')
      canvas.width = 1
      canvas.height = 1
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      // The canvas turns any CSS colour (oklch, color-mix) into sRGB
      const rgba = (colour: string): Rgba => {
        context.clearRect(0, 0, 1, 1)
        context.fillStyle = colour
        context.fillRect(0, 0, 1, 1)
        const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
        return [r, g, b, a / 255]
      }
      const layersOf = (element: Element): Layer[] => {
        const layers: Layer[] = []
        for (
          let node: Element | null = element;
          node;
          node = node.parentElement
        ) {
          const style = getComputedStyle(node)
          layers.push({
            background: rgba(style.backgroundColor),
            image: style.backgroundImage !== 'none',
            opacity: Number(style.opacity),
          })
        }
        return layers
      }
      const borderOf = (element: Element): Rgba | undefined => {
        const style = getComputedStyle(element)
        const drawn = ['top', 'right', 'bottom', 'left'].every(
          (side) =>
            parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
            !['none', 'hidden'].includes(
              style.getPropertyValue(`border-${side}-style`)
            )
        )
        const colour = drawn ? rgba(style.borderTopColor) : undefined
        return colour && colour[3] > 0 ? colour : undefined
      }
      const inScope = (element: Element) => {
        const { width, height } = element.getBoundingClientRect()
        return (
          width >= 4 &&
          height >= 4 &&
          element.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          }) &&
          !element.matches(':disabled, [aria-disabled="true"]') &&
          !element.closest('[inert], [aria-hidden="true"]') &&
          !excluded.some((selector) => element.closest(selector))
        )
      }
      const describe = (element: Element) => {
        const labels = (element as HTMLInputElement).labels
        const name =
          element.getAttribute('aria-label') ??
          labels?.[0]?.textContent ??
          element.getAttribute('placeholder') ??
          element.textContent
        const role = element.getAttribute('role')
        const short = name?.replace(/\s+/g, ' ').trim().slice(0, 40)
        return `${element.tagName.toLowerCase()}${role ? `[role=${role}]` : ''}${short ? ` "${short}"` : ''}`
      }

      const edges: EdgeReading[] = []
      const framed = new Set<Element>()
      for (const field of document.querySelectorAll(fields)) {
        if (!inScope(field)) {
          continue
        }
        const border = borderOf(field)
        if (border) {
          edges.push({
            target: describe(field),
            layers: layersOf(field),
            border,
          })
          continue
        }
        // A frame around a borderless field, such as a quantity's or a price's, draws its border
        const height = field.getBoundingClientRect().height
        let frame = field.parentElement
        for (let depth = 0; frame && depth < 3; depth++) {
          const frameBorder = borderOf(frame)
          if (
            frameBorder &&
            frame.getBoundingClientRect().height <= height * 2 + 16
          ) {
            if (!framed.has(frame)) {
              framed.add(frame)
              frame.setAttribute('data-a11y-frame', '')
              edges.push({
                target: `${describe(frame)} around ${describe(field)}`,
                layers: layersOf(frame),
                border: frameBorder,
              })
            }
            break
          }
          frame = frame.parentElement
        }
      }
      for (const button of document.querySelectorAll(buttons)) {
        const border = button.matches(fields) ? undefined : borderOf(button)
        if (border && inScope(button)) {
          edges.push({
            target: describe(button),
            layers: layersOf(button),
            border,
          })
        }
      }

      const placeholders: PlaceholderReading[] = []
      for (const field of document.querySelectorAll<
        HTMLInputElement | HTMLTextAreaElement
      >('input[placeholder], textarea[placeholder]')) {
        if (
          !field.placeholder.trim() ||
          !field.matches(fields) ||
          !inScope(field)
        ) {
          continue
        }
        const style = getComputedStyle(field, '::placeholder')
        const [r, g, b, alpha] = rgba(style.color)
        const font = getComputedStyle(field)
        const size = parseFloat(font.fontSize)
        placeholders.push({
          target: describe(field),
          layers: layersOf(field),
          placeholder: [r, g, b, alpha * Number(style.opacity || 1)],
          // WCAG's large text: 18pt, or 14pt bold
          large:
            size >= 24 || (size >= 18.66 && Number(font.fontWeight) >= 700),
        })
      }
      return { edges, placeholders }
    },
    {
      fields: FIELDS,
      buttons: BUTTONS,
      excluded: Object.keys(EXCLUDED_ELEMENTS),
    }
  )
}

/** Runs `measure` with `pseudoClasses` forced on every element `selector` matches, then lets the page go back. */
async function withForcedState<T>(
  page: Page,
  selector: string,
  pseudoClasses: string[],
  measure: () => Promise<T>
): Promise<T> {
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('DOM.enable')
    await cdp.send('CSS.enable')
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 })
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', {
      nodeId: root.nodeId,
      selector,
    })
    // A node React replaced meanwhile has no state left to force or undo
    const force = (forcedPseudoClasses: string[]) =>
      Promise.all(
        nodeIds.map((nodeId) =>
          cdp
            .send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses })
            .catch(() => undefined)
        )
      )
    await force(pseudoClasses)
    try {
      await waitForAnimations(page)
      return await measure()
    } finally {
      await force([])
      await waitForAnimations(page)
    }
  } finally {
    await cdp.detach()
  }
}

/**
 * Checks the page as it is now breaks no WCAG 2.2 A or AA rule, contrast axe
 * does not measure included; lists each violation with its elements.
 *
 * Placeholders need 4.5:1 on their field, at rest and focused; the edges of
 * fields and outlined buttons 3:1 against their surroundings, at rest and
 * hovered. Hovered, axe checks the text contrast again.
 */
export async function expectNoAccessibilityViolations(page: Page) {
  await waitForAnimations(page)
  const axeAtRest = await axeViolations(page)
  const atRest = await readControls(page)
  const violations = [
    ...axeAtRest,
    ...edgeViolations(atRest.edges, 'at rest'),
    ...placeholderViolations(atRest.placeholders, 'at rest'),
  ]

  // Hover styles apply only where the device can hover
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    const hovered = await withForcedState(
      page,
      HOVERED,
      ['hover'],
      async () => ({
        text: await hoverTextViolations(page, axeAtRest),
        controls: await readControls(page),
      })
    )
    violations.push(
      ...hovered.text,
      ...edgeViolations(hovered.controls.edges, 'hover')
    )
  }

  const focused = await withForcedState(
    page,
    'input[placeholder], textarea[placeholder]',
    ['focus', 'focus-visible'],
    () => readControls(page)
  )
  violations.push(...placeholderViolations(focused.placeholders, 'focus'))
  await page.evaluate(() =>
    document
      .querySelectorAll('[data-a11y-frame]')
      .forEach((frame) => frame.removeAttribute('data-a11y-frame'))
  )

  expect(violations, 'WCAG 2.2 A and AA violations').toEqual([])
}
