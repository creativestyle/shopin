import { act, renderHook } from '@testing-library/react'
import { useCarouselConfig } from '../hooks/use-carousel-config'

type ChangeListener = (event: { matches: boolean }) => void

let changeListeners: ChangeListener[] = []

/** A browser whose user asks for reduced motion, or not. */
function preferReducedMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches:
        query === '(prefers-reduced-motion: reduce)'
          ? reduce
          : query === '(prefers-reduced-motion: no-preference)' && !reduce,
      media: query,
      addEventListener: (_: string, listener: ChangeListener) =>
        changeListeners.push(listener),
      removeEventListener: (_: string, listener: ChangeListener) => {
        changeListeners = changeListeners.filter((other) => other !== listener)
      },
    }),
  })
}

/** The user changes the setting while the page is open; the hook listens to `no-preference`. */
const changeTo = (reduce: boolean) =>
  act(() =>
    changeListeners.forEach((listener) => listener({ matches: !reduce }))
  )

describe('useCarouselConfig scroll behaviour', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia')
    changeListeners = []
  })

  it('scrolls smoothly when the user has no motion preference', () => {
    preferReducedMotion(false)

    const { result } = renderHook(() => useCarouselConfig())

    expect(result.current.scrollBehaviorPreference).toBe('smooth')
  })

  it('scrolls at once when the user asks for reduced motion', () => {
    preferReducedMotion(true)

    const { result } = renderHook(() => useCarouselConfig())

    expect(result.current.scrollBehaviorPreference).toBe('auto')
  })

  it('follows the preference when the user changes it', () => {
    preferReducedMotion(false)
    const { result } = renderHook(() => useCarouselConfig())

    changeTo(true)
    expect(result.current.scrollBehaviorPreference).toBe('auto')

    changeTo(false)
    expect(result.current.scrollBehaviorPreference).toBe('smooth')
  })

  it('stops listening once unmounted', () => {
    preferReducedMotion(false)
    const { unmount } = renderHook(() => useCarouselConfig())

    unmount()

    expect(changeListeners).toEqual([])
  })
})
