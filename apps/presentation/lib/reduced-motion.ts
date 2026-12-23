import { useSyncExternalStore } from 'react'

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/** Whether the user asks for reduced motion now; false in a browser without media queries. */
export function matchesReducedMotion(): boolean {
  return window.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false
}

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia?.(REDUCED_MOTION_QUERY)
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

/** The same for rendering, following a change: false on the server and while hydrating, so the markup matches. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    matchesReducedMotion,
    () => false
  )
}

/** How a script should scroll: smoothly, or at once when the user asks for reduced motion. */
export function preferredScrollBehavior(): ScrollBehavior {
  return matchesReducedMotion() ? 'auto' : 'smooth'
}
