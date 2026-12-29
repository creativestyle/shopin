'use client'

import { useTransition } from 'react'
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
            startTransition(retry)
          }
        }}
      >
        {isPending ? 'Trying again...' : 'Try again'}
      </button>
    </RootFallbackShell>
  )
}
