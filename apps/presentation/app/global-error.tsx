'use client'

import { useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { urlPrefixToRfc } from '@config/constants/i18n'
import { SITE_ERROR_TEXT } from '@core/i18n/site-error'
import { RootFallbackShell } from './root-fallback-shell'

/**
 * Top-level error boundary required by Next.js App Router.
 * Must render its own <html> and <body> because it replaces the root layout.
 * The [variant]/[locale]/layout.tsx renders <html lang={locale}> for all normal
 * routes; this component handles errors thrown above or outside that layout.
 * The language comes from the URL and the texts are built in: neither needs the BFF.
 */
export default function GlobalError({
  error: _error,
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const language = urlPrefixToRfc(usePathname().split('/')[1] ?? '')
  const text = SITE_ERROR_TEXT[language]

  return (
    <RootFallbackShell lang={language}>
      <title>{text.title}</title>
      <h1 id='site-error'>{text.title}</h1>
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
        {isPending ? text.retrying : text.retry}
      </button>
    </RootFallbackShell>
  )
}
