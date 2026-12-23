/**
 * The page-level accessibility check: axe's WCAG 2.2 A and AA rules on the
 * page as a shopper sees it, menus and dialogs open included, and the contrast
 * axe does not measure: placeholders, the edges of fields and outlined
 * buttons, and text over images. Controls are checked at rest and hovered
 * (where the device can hover, axe's text contrast included), placeholders
 * also in a focused field.
 */

import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

/** axe's tags for the WCAG 2.0, 2.1 and 2.2 A and AA rules. */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Rules the check leaves out, by axe rule id, each with its reason. The one place for them. */
const EXCLUDED_RULES: Record<string, string> = {}

/** Elements the check leaves out, by CSS selector, each with its reason. The one place for them. */
const EXCLUDED_ELEMENTS: Record<string, string> = {}

/** Elements one rule leaves out, by axe rule id, then CSS selector, each with its reason. The one place for them. */
const EXCLUDED_FROM_RULES: Record<string, Record<string, string>> = {
  'target-size': {
    '[data-slot="slider-thumb"]':
      "SC 2.5.8 exempts a target whose function another control on the page offers: the price range's Min and Max fields set the same values",
  },
}

/** Text fields: their edge (a border, one side of it or a ring), else their fill or a frame's, shows where to type. */
const TEXT_FIELDS = [
  'input:not([type="hidden"], [type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"], [type="image"], [type="submit"], [type="button"], [type="reset"])',
  'textarea',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="spinbutton"]',
].join(', ')

/** Toggles: their edge, else their fill, is the control. */
const TOGGLES =
  'input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"], [role="switch"], [role="slider"]'

/** Buttons, links, dropdown triggers and menu options: their edge is checked where they, or a decorative box inside them, draw an outline. */
const BUTTONS =
  'button, [role="button"], [role="combobox"], [role="menuitemcheckbox"], [role="menuitemradio"], a[href], select, input[type="submit"], input[type="button"], input[type="reset"]'

/** The hover pass hovers every control a pointer can rest on, and the frames around fields. */
const HOVERED = `${TEXT_FIELDS}, ${TOGGLES}, ${BUTTONS}, label, summary, [role="tab"], [role="option"], [role="menuitem"], [role="menuitemcheckbox"], [data-a11y-frame]`

/** A link stretched over a whole card: hidden while axe measures text, which it would otherwise call covered. */
const STRETCHED_LINK = '[data-stretched-link]'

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

/** A control's edge as the page draws it: the element drawing it, then every element around it. */
export interface EdgeReading {
  target: string
  /** A field's or toggle's fill shows its extent; a button needs an outline of its own. */
  kind: 'field' | 'button'
  layers: Layer[]
  /** Its border (or one side of it) or ring; none where it draws neither. */
  border?: Rgba
}

/** A field's placeholder as the page draws it: the field, then every element around it. */
export interface PlaceholderReading {
  target: string
  layers: Layer[]
  placeholder: Rgba
  large: boolean
}

/** What one element paints under a text: its background as it shows, or an image of unknown colours. */
export interface Paint {
  /** Alpha includes the opacity the element and every element around it show it with. */
  colour: Rgba
  image: boolean
}

/** A text axe could not measure, with axe's reason, and what lies under it from just under the text down to the page. */
export interface UnmeasuredText {
  target: string
  /** axe's reason, such as bgImage, imgNode, bgOverlap or pseudoContent. */
  reason: string
  /** The text's colour as it shows, and what the elements under it paint, top first. */
  behind?: { text: Rgba; stack: Paint[] }
  /** Why nothing measures the text, where nothing does. */
  unmeasurable?: string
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

/** Greys from black to white: what an image behind a text may show there. */
const IMAGE_GREYS: Rgba[] = Array.from({ length: 18 }, (_, step) => {
  const grey = Math.round((step * 255) / 17)
  return [grey, grey, grey, 1]
})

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
 * when stronger, its fill's. A field or toggle without a border of its own
 * colour is measured by its fill; a button without one draws no outline, so
 * undefined, as behind a background image.
 */
export function edgeContrast({
  kind,
  layers,
  border,
}: Pick<EdgeReading, 'kind' | 'layers' | 'border'>): number | undefined {
  const outside = painted(TRANSPARENT, layers.slice(1))
  const fill = painted(TRANSPARENT, layers)
  const line = border && painted(border, layers)
  if (!outside || !fill || (border && !line)) {
    return undefined
  }
  if (!line || contrastRatio(line, fill) < 1.01) {
    return kind === 'field' ? contrastRatio(fill, outside) : undefined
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

/** The lowest contrast a text keeps over what lies under it: over each grey from black to white where an image does. */
export function contrastBehind({
  text,
  stack,
}: NonNullable<UnmeasuredText['behind']>): number {
  const backdrops = stack.some(({ image }) => image) ? IMAGE_GREYS : [WHITE]
  return Math.min(
    ...backdrops.map((grey) => {
      let ground = WHITE
      for (const { colour, image } of [...stack].reverse()) {
        ground = composite(
          image ? [grey[0], grey[1], grey[2], colour[3]] : colour,
          ground
        )
      }
      return contrastRatio(composite(text, ground), ground)
    })
  )
}

/** The minimum ratio of a text: 4.5:1, 3:1 in large text. */
const minimumFor = (large: boolean) =>
  large ? MIN_CONTRAST.largeText : MIN_CONTRAST.text

/** Whether a text axe could not measure fails: below its minimum at worst, or measured by nothing. */
export function unmeasuredTextFails(text: UnmeasuredText): boolean {
  return !text.behind || contrastBehind(text.behind) < minimumFor(text.large)
}

/** One violation in `state` listing `elements`, or none without any. */
function violation(
  rule: string,
  help: string,
  elements: string[]
): Violation[] {
  return elements.length ? [{ rule, impact: 'serious', help, elements }] : []
}

/** The edges below 3:1, as one violation in `state`. */
export function edgeViolations(
  readings: EdgeReading[],
  state: string
): Violation[] {
  return violation(
    `boundary-contrast (${state})`,
    `Edges of fields and outlined buttons must have a contrast of at least ${MIN_CONTRAST.boundary}:1 against their surroundings`,
    readings.flatMap((reading) => {
      const ratio = edgeContrast(reading)
      return ratio !== undefined && ratio < MIN_CONTRAST.boundary
        ? [`${reading.target}: ${ratio.toFixed(2)}:1`]
        : []
    })
  )
}

/** The placeholders below 4.5:1 (3:1 in large text), as one violation in `state`. */
export function placeholderViolations(
  readings: PlaceholderReading[],
  state: string
): Violation[] {
  return violation(
    `placeholder-contrast (${state})`,
    `Placeholders must have a contrast of at least ${MIN_CONTRAST.text}:1 (${MIN_CONTRAST.largeText}:1 in large text) on their field`,
    readings.flatMap((reading) => {
      const ratio = placeholderContrast(reading)
      const minimum = reading.large ? MIN_CONTRAST.largeText : MIN_CONTRAST.text
      return ratio !== undefined && ratio < minimum
        ? [`${reading.target}: ${ratio.toFixed(2)}:1`]
        : []
    })
  )
}

/**
 * The texts axe could not measure, measured here, as one violation in `state`:
 * a text below 4.5:1 (3:1 large) at its worst over what lies under it, or one
 * nothing measures.
 */
export function unmeasuredTextViolations(
  texts: UnmeasuredText[],
  state: string
): Violation[] {
  return violation(
    `color-contrast-unmeasured (${state})`,
    `Text axe cannot measure must have a contrast of at least ${MIN_CONTRAST.text}:1 (${MIN_CONTRAST.largeText}:1 large), over any image under it`,
    texts
      .filter(unmeasuredTextFails)
      .map((text) =>
        text.behind
          ? `${text.target}: ${contrastBehind(text.behind).toFixed(2)}:1${text.behind.stack.some(({ image }) => image) ? ' at worst over the image under it' : ''} (${text.reason})`
          : `${text.target}: not measured, ${text.unmeasurable} (${text.reason})`
      )
  )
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

/** axe's results of `rules` (else of every WCAG 2.2 A and AA rule but text contrast and the rules that leave elements out), with `excluded` left out too. */
async function runAxe(
  page: Page,
  { rules, excluded = [] }: { rules?: string[]; excluded?: string[] } = {}
) {
  let builder = new AxeBuilder({ page })
  builder = rules
    ? builder.withRules(rules)
    : builder
        .withTags(WCAG_22_AA)
        .disableRules([
          ...Object.keys(EXCLUDED_RULES),
          ...Object.keys(EXCLUDED_FROM_RULES),
          'color-contrast',
        ])
  for (const selector of [...Object.keys(EXCLUDED_ELEMENTS), ...excluded]) {
    builder = builder.exclude(selector)
  }
  return builder.analyze()
}

/** Violations as the check lists them: rule, impact, help and the elements' selectors. */
const asViolations = (
  violations: Awaited<ReturnType<typeof runAxe>>['violations']
): Violation[] =>
  violations.map((result) => ({
    rule: result.id,
    impact: result.impact,
    help: result.help,
    elements: result.nodes.map((node) => node.target.join(' ')),
  }))

/** axe's violations of every WCAG 2.2 A and AA rule but text contrast, each rule leaving out the elements it exempts. */
async function axeViolations(page: Page): Promise<Violation[]> {
  const violations = asViolations((await runAxe(page)).violations)
  for (const [rule, exempt] of Object.entries(EXCLUDED_FROM_RULES)) {
    if (!(rule in EXCLUDED_RULES)) {
      const { violations: ruleViolations } = await runAxe(page, {
        rules: [rule],
        excluded: Object.keys(exempt),
      })
      violations.push(...asViolations(ruleViolations))
    }
  }
  return violations
}

/**
 * axe's text contrast with the stretched links hidden: the texts below 4.5:1
 * (3:1 large), and the ones it could not measure, read for measuring over
 * images. Elements failing in `alreadyFailing` are left out.
 */
async function textContrast(
  page: Page,
  alreadyFailing: Set<string> = new Set()
): Promise<{ violations: Violation[]; unmeasured: UnmeasuredText[] }> {
  if ('color-contrast' in EXCLUDED_RULES) {
    return { violations: [], unmeasured: [] }
  }
  const hidden = await page.addStyleTag({
    content: `${STRETCHED_LINK} { visibility: hidden !important }`,
  })
  try {
    const results = await runAxe(page, { rules: ['color-contrast'] })
    const violations = asViolations(results.violations).flatMap((result) => {
      const elements = result.elements.filter(
        (element) => !alreadyFailing.has(element)
      )
      return elements.length ? [{ ...result, elements }] : []
    })
    const incomplete = results.incomplete.flatMap(({ nodes }) =>
      nodes.flatMap(({ target, any }) => {
        const data = any[0]?.data as { messageKey?: string } | undefined
        const selector = target.join(' ')
        return alreadyFailing.has(selector)
          ? []
          : [{ target: selector, reason: data?.messageKey ?? 'unknown' }]
      })
    )
    return { violations, unmeasured: await readUnmeasured(page, incomplete) }
  } finally {
    await hidden.evaluate((style) => (style as Element).remove())
  }
}

/**
 * Reads what lies under each text axe could not measure: the elements the
 * middle of one of its lines hits below it, pointer events forced on so none
 * is skipped. Images count as unknown colours; a pseudo-element big enough to
 * be a background leaves the text unmeasured. Elements over the text are left
 * out.
 */
async function readUnmeasured(
  page: Page,
  texts: { target: string; reason: string }[]
): Promise<UnmeasuredText[]> {
  return page.evaluate((texts) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    const rgba = (colour: string): Rgba => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = colour
      context.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
      return [r, g, b, a / 255]
    }
    const shownOpacity = (node: Element) => {
      let opacity = 1
      for (let n: Element | null = node; n; n = n.parentElement) {
        opacity *= Number(getComputedStyle(n).opacity)
      }
      return opacity
    }
    const fades = (colour: Rgba, opacity: number): Rgba => [
      colour[0],
      colour[1],
      colour[2],
      colour[3] * opacity,
    ]
    // A pseudo-element with a fill: a separator line is thin, a background is not
    const paintsPseudoBackground = (node: Element) =>
      ['::before', '::after'].some((pseudo) => {
        const style = getComputedStyle(node, pseudo)
        const width = parseFloat(style.width)
        const height = parseFloat(style.height)
        return (
          style.content !== 'none' &&
          rgba(style.backgroundColor)[3] > 0 &&
          !(width <= 2 || height <= 2)
        )
      })
    const forced = document.createElement('style')
    forced.textContent = '* { pointer-events: auto !important }'
    document.head.append(forced)
    const scroll = [window.scrollX, window.scrollY]
    try {
      return texts.map((text): UnmeasuredText => {
        const element = document.querySelector(text.target)
        if (!element) {
          return { ...text, unmeasurable: 'not found', large: false }
        }
        const font = getComputedStyle(element)
        const size = parseFloat(font.fontSize)
        // WCAG's large text: 18pt, or 14pt bold
        const large =
          size >= 24 || (size >= 18.66 && Number(font.fontWeight) >= 700)
        element.scrollIntoView({ block: 'center', inline: 'nearest' })
        // The middle of a line of it: a wrapped inline text's own box has a gap between its lines
        let hits: Element[] = []
        let index = -1
        for (const line of element.getClientRects()) {
          hits = document.elementsFromPoint(
            line.left + line.width / 2,
            line.top + line.height / 2
          )
          index = hits.findIndex(
            (hit) => hit === element || element.contains(hit)
          )
          if (index >= 0) {
            break
          }
        }
        if (index < 0) {
          return { ...text, unmeasurable: 'not on screen', large }
        }
        const stack: Paint[] = []
        const seen = new Set<Element>()
        for (const hit of hits.slice(index)) {
          const node = hit.closest('svg') ?? hit
          if (element.contains(node) && node !== element) {
            continue
          }
          if (seen.has(node)) {
            continue
          }
          seen.add(node)
          if (paintsPseudoBackground(node)) {
            return {
              ...text,
              unmeasurable: 'a pseudo-element paints under it',
              large,
            }
          }
          const style = getComputedStyle(node)
          const image =
            ['IMG', 'svg', 'VIDEO', 'CANVAS', 'PICTURE'].includes(
              node.tagName
            ) || style.backgroundImage !== 'none'
          stack.push({
            colour: image
              ? [0, 0, 0, shownOpacity(node)]
              : fades(rgba(style.backgroundColor), shownOpacity(node)),
            image,
          })
        }
        return {
          ...text,
          behind: {
            text: fades(rgba(font.color), shownOpacity(element)),
            stack,
          },
          large,
        }
      })
    } finally {
      forced.remove()
      window.scrollTo(scroll[0], scroll[1])
    }
  }, texts)
}

/**
 * Reads the edges of shown, enabled fields, toggles and outlined buttons and
 * the placeholders of shown, enabled fields, outside excluded elements. Marks
 * each frame drawing a borderless field's edge with `data-a11y-frame`, so the
 * hover pass hovers it too.
 */
async function readControls(
  page: Page
): Promise<{ edges: EdgeReading[]; placeholders: PlaceholderReading[] }> {
  return page.evaluate(
    ({ textFields, toggles, buttons, excluded }) => {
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
      const drawnSides = (style: CSSStyleDeclaration) =>
        ['bottom', 'top', 'left', 'right'].filter(
          (side) =>
            parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
            !['none', 'hidden'].includes(
              style.getPropertyValue(`border-${side}-style`)
            )
        )
      // The widest box-shadow drawn as a line around the box: no offset, no blur
      const ringOf = (style: CSSStyleDeclaration): Rgba | undefined => {
        const rings = style.boxShadow
          .split(/,(?![^(]*\))/)
          .flatMap((shadow) => {
            const match =
              /^\s*(.+?)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+(-?[\d.]+)px(\s+inset)?\s*$/.exec(
                shadow
              )
            if (
              !match ||
              +match[2] ||
              +match[3] ||
              +match[4] ||
              +match[5] <= 0
            ) {
              return []
            }
            const colour = rgba(match[1])
            return colour[3] > 0 ? [{ colour, spread: +match[5] }] : []
          })
          .sort((a, b) => b.spread - a.spread)
        return rings[0]?.colour
      }
      // Fields and toggles: any drawn side (an underline) or a ring; buttons: a border all round, or a ring
      const edgeOf = (element: Element, kind: EdgeReading['kind']) => {
        const style = getComputedStyle(element)
        const sides = drawnSides(style)
        if (kind === 'field' ? sides.length > 0 : sides.length === 4) {
          const colour = rgba(
            style.getPropertyValue(`border-${sides[0]}-color`)
          )
          if (colour[3] > 0) {
            return colour
          }
        }
        return ringOf(style)
      }
      const isFilled = (element: Element) =>
        rgba(getComputedStyle(element).backgroundColor)[3] > 0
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
      const seen = new Set<Element>()
      const read = (
        element: Element,
        kind: EdgeReading['kind'],
        target = describe(element)
      ) => {
        if (!seen.has(element)) {
          seen.add(element)
          edges.push({
            target,
            kind,
            layers: layersOf(element),
            border: edgeOf(element, kind),
          })
        }
      }
      for (const field of document.querySelectorAll(textFields)) {
        if (!inScope(field)) {
          continue
        }
        if (edgeOf(field, 'field') || isFilled(field)) {
          read(field, 'field')
          continue
        }
        // A frame around a bare field, such as a quantity's, a price's or the search's, draws its edge
        const height = field.getBoundingClientRect().height
        let frame = field.parentElement
        let framed = false
        for (let depth = 0; frame && depth < 3 && !framed; depth++) {
          if (
            (edgeOf(frame, 'field') || isFilled(frame)) &&
            frame.getBoundingClientRect().height <= height * 2 + 16
          ) {
            frame.setAttribute('data-a11y-frame', '')
            read(frame, 'field', `${describe(frame)} around ${describe(field)}`)
            framed = true
          }
          frame = frame.parentElement
        }
        if (!framed) {
          read(field, 'field')
        }
      }
      for (const toggle of document.querySelectorAll(toggles)) {
        if (inScope(toggle)) {
          read(toggle, 'field')
        }
      }
      for (const button of document.querySelectorAll(buttons)) {
        if (button.matches(`${textFields}, ${toggles}`) || !inScope(button)) {
          continue
        }
        if (edgeOf(button, 'button')) {
          read(button, 'button')
          continue
        }
        // A decorative box inside it draws the outline, such as a swatch or a checkbox item's box
        for (const box of button.querySelectorAll('[aria-hidden="true"]')) {
          if (
            box.checkVisibility({
              opacityProperty: true,
              visibilityProperty: true,
            }) &&
            edgeOf(box, 'button')
          ) {
            read(box, 'button', `${describe(box)} in ${describe(button)}`)
          }
        }
      }

      const placeholders: PlaceholderReading[] = []
      for (const field of document.querySelectorAll<
        HTMLInputElement | HTMLTextAreaElement
      >('input[placeholder], textarea[placeholder]')) {
        if (
          !field.placeholder.trim() ||
          !field.matches(textFields) ||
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
      textFields: TEXT_FIELDS,
      toggles: TOGGLES,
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
 * Every WCAG 2.2 A and AA violation of the page as it is now, contrast axe
 * does not measure included, each with its elements.
 *
 * Placeholders need 4.5:1 on their field, at rest and focused; the edges of
 * fields and outlined buttons 3:1 against their surroundings, at rest and
 * hovered; text axe cannot measure 4.5:1 over what lies under it, any
 * image there at its worst.
 * Hovered, axe checks the text contrast again.
 */
export async function readAccessibilityViolations(
  page: Page
): Promise<Violation[]> {
  await waitForAnimations(page)
  const violations = await axeViolations(page)
  const text = await textContrast(page)
  const atRest = await readControls(page)
  violations.push(
    ...text.violations,
    ...unmeasuredTextViolations(text.unmeasured, 'at rest'),
    ...edgeViolations(atRest.edges, 'at rest'),
    ...placeholderViolations(atRest.placeholders, 'at rest')
  )

  // Hover styles apply only where the device can hover
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    const failing = new Set([
      ...text.violations.flatMap(({ elements }) => elements),
      ...text.unmeasured
        .filter(unmeasuredTextFails)
        .map(({ target }) => target),
    ])
    const hovered = await withForcedState(
      page,
      HOVERED,
      ['hover'],
      async () => ({
        text: await textContrast(page, failing),
        controls: await readControls(page),
      })
    )
    violations.push(
      ...hovered.text.violations.map((result) => ({
        ...result,
        rule: `${result.rule} (hover)`,
      })),
      ...unmeasuredTextViolations(hovered.text.unmeasured, 'hover'),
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
  return violations
}

/** Checks the page as it is now breaks no WCAG 2.2 A or AA rule, contrast axe does not measure included; lists each violation with its elements. */
export async function expectNoAccessibilityViolations(page: Page) {
  expect(
    await readAccessibilityViolations(page),
    'WCAG 2.2 A and AA violations'
  ).toEqual([])
}

/** The check's own test data: each a flaw it must catch, as CSS laid over the contrast fixture page. */
export const CONTRAST_FLAWS = {
  paleBorder: 'input { border-color: #d1d5db }',
  paleUnderline:
    'input { border-width: 0 0 1px; border-color: #e5e7eb } input:hover { border-color: #111 }',
  paleRing:
    'input { border-width: 0; box-shadow: 0 0 0 1px #e5e7eb } input:hover { box-shadow: 0 0 0 1px #111 }',
  bareField:
    'input { border-width: 0; background: transparent } input:hover { border-width: 1px }',
  paleFill:
    'input { border-width: 0; background: #f3f4f6 } input::placeholder, input:focus::placeholder { color: #595959 } input:hover { border-width: 1px }',
  palePlaceholder: 'input::placeholder { color: #9ca3af }',
  palePlaceholderOnFocus: 'input:focus::placeholder { color: #9ca3af }',
  paleBorderOnHover: 'button:hover { border-color: #d1d5db }',
  paleTextOnHover: 'button:hover { color: #d1d5db }',
  paleMenuItemOutline: '.chip { border-color: #e5e7eb }',
  paleBoxInMenuItem: '.box { border-color: #e5e7eb }',
  paleTextUnderStretchedLink: 'article p { color: #d1d5db }',
  darkTextOverImage: '.over-image { color: #333 }',
}

/** An image of one grey, for the fixture's text over an image. */
const FIXTURE_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='320' height='120'><rect width='320' height='120' fill='#888'/></svg>"
)}`

/**
 * Opens a page in colours the check passes, `css` laid over them: a field with
 * a placeholder, an outlined button, menu options outlined by themselves or
 * by a box inside them, a card under a link stretched over it, and a text with
 * a link wrapped over two lines on a dark panel over an image.
 */
export async function openContrastFixture(page: Page, css = '') {
  await page.setContent(`<!doctype html>
<html lang="en">
  <head>
    <title>Contrast fixture</title>
    <style>
      body { margin: 0; padding: 16px; font: 16px/1.5 sans-serif; color: #111; background: #fff }
      input { border: 1px solid #767676; background: #fff; color: #111; padding: 8px }
      input:hover { border-color: #111 }
      input::placeholder { color: #767676; opacity: 1 }
      input:focus::placeholder { color: #767676 }
      button { border: 2px solid #111; background: #fff; color: #111; padding: 8px 16px }
      button:hover { border-color: #111; color: #111 }
      article { position: relative; width: 320px; margin-top: 16px }
      [role='menuitemcheckbox'] { display: flex; align-items: center; gap: 8px; margin-top: 8px; padding: 4px 8px; width: fit-content }
      .chip { border: 1px solid #767676 }
      .chip:hover { border-color: #111 }
      .box { width: 16px; height: 16px; border: 1px solid #767676; background: #fff }
      [role='menuitemcheckbox']:hover .box { border-color: #111 }
      article a { position: absolute; inset: 0 }
      .teaser { position: relative; width: 320px; height: 120px; margin-top: 16px }
      .teaser img { position: absolute; inset: 0 }
      .over-image { position: absolute; left: 16px; bottom: 16px; width: 160px; margin: 0; padding: 8px; background: rgba(15, 15, 15, 0.65); color: #fff }
      .over-image a { color: inherit }
      ${css}
    </style>
  </head>
  <body>
    <main>
      <h1>Contrast fixture</h1>
      <label>Promo code <input placeholder="Enter your code"></label>
      <button type="button">Apply</button>
      <div role="menu" aria-label="Filters">
        <div role="menuitemcheckbox" aria-checked="false" tabindex="-1" class="chip">M</div>
        <div role="menuitemcheckbox" aria-checked="true" tabindex="-1"><span class="box" aria-hidden="true"></span>Cotton</div>
      </div>
      <article><a href="#card" data-stretched-link aria-label="Product card"></a><p>Product name</p></article>
      <div class="teaser"><img src="${FIXTURE_IMAGE}" alt="" width="320" height="120"><p class="over-image">Spring sale: <a href="#sale">every jacket at half price</a></p></div>
    </main>
  </body>
</html>`)
}
