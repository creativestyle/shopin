import { act, renderHook } from '@testing-library/react'
import {
  matchesReducedMotion,
  preferredScrollBehavior,
  usePrefersReducedMotion,
} from '../reduced-motion'

let reduced = false
let listeners: (() => void)[] = []

/** A browser whose user asks for reduced motion, or not; `change()` flips it while the page is open. */
function preferReducedMotion(reduce: boolean) {
  reduced = reduce
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: jest.fn((query: string) => ({
      get matches() {
        return reduced && query === '(prefers-reduced-motion: reduce)'
      },
      media: query,
      addEventListener: (_: string, listener: () => void) =>
        listeners.push(listener),
      removeEventListener: (_: string, listener: () => void) => {
        listeners = listeners.filter((other) => other !== listener)
      },
    })),
  })
}

const change = (reduce: boolean) =>
  act(() => {
    reduced = reduce
    listeners.forEach((listener) => listener())
  })

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia')
  listeners = []
})

describe('matchesReducedMotion', () => {
  it('reads the request when the user asks for reduced motion', () => {
    preferReducedMotion(true)

    expect(matchesReducedMotion()).toBe(true)
  })

  it('reads no request when the user has no motion preference', () => {
    preferReducedMotion(false)

    expect(matchesReducedMotion()).toBe(false)
  })

  it('reads no request in a browser without media queries', () => {
    expect(window.matchMedia).toBeUndefined()

    expect(matchesReducedMotion()).toBe(false)
  })
})

describe('usePrefersReducedMotion', () => {
  it('follows the setting while the page is open', () => {
    preferReducedMotion(false)
    const { result } = renderHook(() => usePrefersReducedMotion())
    expect(result.current).toBe(false)

    change(true)
    expect(result.current).toBe(true)

    change(false)
    expect(result.current).toBe(false)
  })

  it('stops listening once unmounted', () => {
    preferReducedMotion(true)
    const { unmount } = renderHook(() => usePrefersReducedMotion())

    unmount()

    expect(listeners).toEqual([])
  })
})

describe('preferredScrollBehavior', () => {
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
