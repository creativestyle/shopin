'use client'

import { useEffect, useRef, useTransition } from 'react'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'
import { focusFellToPage } from '@/lib/focus'
import { RootFallbackShell } from './root-fallback-shell'

/**
 * Top-level error boundary required by Next.js App Router.
 * Must render its own <html> and <body> because it replaces the root layout.
 * The [variant]/[locale]/layout.tsx renders <html lang={locale}> for all normal
 * routes; this component handles errors thrown above or outside that layout.
 */
export default function GlobalError({
  error: _error,
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const retried = useRef(false)

  // A retry that loads the page unmounts this one: hand focus to the main content
  useEffect(
    () => () => {
      if (retried.current && focusFellToPage()) {
        document.getElementById(MAIN_CONTENT_ID)?.focus()
      }
    },
    []
  )

  return (
    <RootFallbackShell>
      <h1 id='site-error'>Something went wrong</h1>
      {/* A failed retry mounts this page anew: the button takes the focus back, read with the heading */}
      <button
        autoFocus
        aria-describedby='site-error'
        aria-disabled={isPending}
        aria-busy={isPending}
        onClick={() => {
          if (!isPending) {
            retried.current = true
            startTransition(retry)
          }
        }}
      >
        {isPending ? 'Trying again...' : 'Try again'}
      </button>
      <p
        role='status'
        className='fallback-status'
      >
        {isPending ? 'Trying again...' : null}
      </p>
    </RootFallbackShell>
  )
}
