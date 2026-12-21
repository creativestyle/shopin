/** jsdom has no IntersectionObserver or ResizeObserver; components that only need them to exist get no-op ones. */
export function stubObservers() {
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.IntersectionObserver =
    NoopObserver as unknown as typeof IntersectionObserver
  globalThis.ResizeObserver = NoopObserver as unknown as typeof ResizeObserver
}
