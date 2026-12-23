const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/** How a script should scroll: smoothly, or at once when the user asks for reduced motion. */
export function preferredScrollBehavior(): ScrollBehavior {
  return window.matchMedia?.(REDUCED_MOTION_QUERY).matches ? 'auto' : 'smooth'
}
