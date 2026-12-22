'use client'

import { useEffect, useRef } from 'react'
import { focusFellToPage } from '@/lib/focus'

/** Focuses the returned ref's element once it mounts, unless the shopper has already moved focus elsewhere. */
export function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null)

  useEffect(() => {
    if (focusFellToPage()) {
      ref.current?.focus()
    }
  }, [])

  return ref
}
