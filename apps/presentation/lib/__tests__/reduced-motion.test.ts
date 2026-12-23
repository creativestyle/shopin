import { preferredScrollBehavior } from '../reduced-motion'

/** A browser whose user asks for reduced motion, or not. */
function preferReducedMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: jest.fn((query: string) => ({
      matches: reduce && query === '(prefers-reduced-motion: reduce)',
      media: query,
    })),
  })
}

describe('preferredScrollBehavior', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia')
  })

  it('scrolls smoothly when the user has no motion preference', () => {
    preferReducedMotion(false)

    expect(preferredScrollBehavior()).toBe('smooth')
  })

  it('scrolls at once when the user asks for reduced motion', () => {
    preferReducedMotion(true)

    expect(preferredScrollBehavior()).toBe('auto')
  })

  it('follows a preference changed after the page loaded', () => {
    preferReducedMotion(false)
    expect(preferredScrollBehavior()).toBe('smooth')

    preferReducedMotion(true)

    expect(preferredScrollBehavior()).toBe('auto')
  })

  it('scrolls smoothly in a browser without media queries', () => {
    expect(window.matchMedia).toBeUndefined()

    expect(preferredScrollBehavior()).toBe('smooth')
  })
})
