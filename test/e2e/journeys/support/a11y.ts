/**
 * The page-level accessibility check: axe's WCAG 2.2 A and AA rules on the
 * page as a shopper sees it, menus and dialogs open included. And what a step
 * sets moving, for the reduced-motion checks.
 */

import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page } from '@playwright/test'

/** axe's tags for the WCAG 2.0, 2.1 and 2.2 A and AA rules. */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Rules the check leaves out, by axe rule id, each with its reason. The one place for them. */
const EXCLUDED_RULES: Record<string, string> = {}

/** Elements the check leaves out, by CSS selector, each with its reason. The one place for them. */
const EXCLUDED_ELEMENTS: Record<string, string> = {}

/** Waits until nothing has moved for two frames: no finite animation or transition runs, nothing scrolls. Contrast read mid-fade is wrong. */
async function waitForAnimations(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let scrolled = false
        const onScroll = () => {
          scrolled = true
        }
        document.addEventListener('scroll', onScroll, true)
        let stillFrames = 0
        const check = () => {
          const animating = document
            .getAnimations()
            .some(
              (animation) =>
                animation.playState === 'running' &&
                animation.effect?.getComputedTiming().iterations !== Infinity
            )
          stillFrames = animating || scrolled ? 0 : stillFrames + 1
          scrolled = false
          if (stillFrames < 2) {
            requestAnimationFrame(check)
            return
          }
          document.removeEventListener('scroll', onScroll, true)
          resolve()
        }
        requestAnimationFrame(check)
      })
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

/** Checks keyboard focus is inside `scope`, as it is in a dialog that has just opened. */
export async function expectFocusInside(scope: Locator) {
  await expect
    .poll(
      () =>
        scope.evaluate((element) => element.contains(document.activeElement)),
      { message: 'keyboard focus inside' }
    )
    .toBe(true)
}

/** An animation, transition or scroll the page ran during a step. */
export interface Motion {
  /** A CSS `animation` or `transition`, a `script` animation (element.animate()) or a `scroll`. */
  kind: 'animation' | 'transition' | 'script' | 'scroll'
  /** The keyframes' name or the transitioned property; `scroll` for a scroll. */
  name: string
  /** The element that moved, described for the failure message. */
  element: string
  /** How long it ran in ms, its delay included; a scroll from its first scroll event to its last. */
  ms: number
  /** Whether it moved the element the step is about: that element or something holding it, not a button inside it that changes colour. */
  ofElement: boolean
}

/** The longest anything may move with reduced motion requested: 0.01 s. */
const REDUCED_MOTION_LIMIT_MS = 10

/** In the page: notes every animation and transition each frame, and every run of scroll events (it ends at scrollend or after a pause); `stop()` returns them. */
function watchMotion() {
  // Two instant scrolls this far apart are two scrolls, not one smooth one
  const SCROLL_PAUSE_MS = 100
  type Noted = {
    kind: Motion['kind']
    name: string
    node: EventTarget | null
    pseudo: string
    ms: number
  }
  const noted: Noted[] = []
  const seen = new WeakSet<Animation>()
  const scrollRuns = new Map<
    EventTarget,
    Noted & { first: number; last: number }
  >()

  const note = () => {
    for (const animation of document.getAnimations()) {
      if (seen.has(animation)) {
        continue
      }
      seen.add(animation)
      const effect = animation.effect as KeyframeEffect | null
      const kind =
        animation instanceof CSSAnimation
          ? 'animation'
          : animation instanceof CSSTransition
            ? 'transition'
            : 'script'
      noted.push({
        kind,
        name:
          animation instanceof CSSAnimation
            ? animation.animationName
            : animation instanceof CSSTransition
              ? animation.transitionProperty
              : animation.id,
        node: effect?.target ?? null,
        pseudo: effect?.pseudoElement ?? '',
        ms: Number(effect?.getComputedTiming().endTime ?? 0),
      })
    }
  }
  const scrolledNode = (event: Event) =>
    event.target instanceof Document
      ? event.target.scrollingElement
      : event.target
  const onScroll = (event: Event) => {
    const node = scrolledNode(event)
    if (!node) {
      return
    }
    const run = scrollRuns.get(node)
    if (run && event.timeStamp - run.last <= SCROLL_PAUSE_MS) {
      run.last = event.timeStamp
      run.ms = run.last - run.first
      return
    }
    const started = {
      kind: 'scroll' as const,
      name: 'scroll',
      node,
      pseudo: '',
      ms: 0,
      first: event.timeStamp,
      last: event.timeStamp,
    }
    noted.push(started)
    scrollRuns.set(node, started)
  }
  const onScrollEnd = (event: Event) => {
    const node = scrolledNode(event)
    if (node) {
      scrollRuns.delete(node)
    }
  }
  document.addEventListener('scroll', onScroll, true)
  document.addEventListener('scrollend', onScrollEnd, true)
  let frame = 0
  const noteEachFrame = () => {
    note()
    frame = requestAnimationFrame(noteEachFrame)
  }
  noteEachFrame()

  const describe = (node: EventTarget | null, pseudo: string) => {
    if (!(node instanceof Element)) {
      return String(node)
    }
    const named = ['role', 'aria-label', 'data-slot']
      .map((name) => [name, node.getAttribute(name)])
      .filter(([, value]) => value)
      .map(([name, value]) => `[${name}="${value}"]`)
      .join('')
    const classes = [...node.classList]
      .slice(0, 3)
      .map((name) => `.${name}`)
      .join('')
    return `${node.localName}${named || classes}${pseudo}`
  }

  return {
    stop(element: Node | null): Motion[] {
      cancelAnimationFrame(frame)
      note()
      document.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('scrollend', onScrollEnd, true)
      return noted.map(({ kind, name, node, pseudo, ms }) => ({
        kind,
        name,
        element: describe(node, pseudo),
        ms,
        ofElement:
          !!element &&
          node instanceof Element &&
          node !== document.body &&
          node !== document.documentElement &&
          node.contains(element),
      }))
    },
  }
}

/**
 * Takes a step and returns every animation, transition and scroll the page ran
 * until nothing moved any more. `element` is what the step shows, hides or
 * moves: there before the step or after it.
 */
export async function recordMotion(
  page: Page,
  element: Locator,
  step: () => Promise<unknown>
): Promise<Motion[]> {
  // One look, not count() then elementHandle(): an element going away in between would be waited for forever
  const found = await element.elementHandles()
  if (found.length > 1) {
    throw new Error(`recordMotion: ${element} matches ${found.length} elements`)
  }
  const before = found[0] ?? null
  const watch = await page.evaluateHandle(watchMotion)
  await step()
  const target = before ?? (await element.elementHandle())
  await waitForAnimations(page)
  const motions = await watch.evaluate(
    (watching, node) => watching.stop(node),
    target
  )
  await watch.dispose()
  await target?.dispose()
  return motions
}

/** Checks nothing moved longer than reduced motion allows (0.01 s): the step's element or anything else on the page. */
export function expectNoMotion(motions: Motion[]) {
  expect(
    motions.filter(({ ms }) => ms > REDUCED_MOTION_LIMIT_MS),
    'animations, transitions and scrolls longer than 0.01 s'
  ).toEqual([])
}

/** Checks the step's element still moves without reduced motion: an animation, transition or scroll of it, or of what holds it, ran longer than 0.01 s. */
export function expectMotion(motions: Motion[]) {
  expect(
    motions.some(
      ({ ofElement, ms }) => ofElement && ms > REDUCED_MOTION_LIMIT_MS
    ),
    `a motion of the element longer than 0.01 s, among ${JSON.stringify(motions)}`
  ).toBe(true)
}
