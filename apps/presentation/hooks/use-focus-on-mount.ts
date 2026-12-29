'use client'

import { useEffect, useRef } from 'react'

/** Focuses the returned ref's element once it mounts, unless the shopper has already moved focus elsewhere. */
export function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null)

  useEffect(() => {
    const active = document.activeElement
    // Focus on <body> or a container such as <main> was not moved by the shopper
    if (!active || active.contains(ref.current)) {
      ref.current?.focus()
    }
  }, [])

  return ref
}
