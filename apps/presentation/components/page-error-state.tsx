'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ErrorDisplay } from '@/components/ui/error-display'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'
import { focusFellToPage } from '@/lib/focus'

const focusMainContent = () => {
  if (focusFellToPage()) {
    document.getElementById(MAIN_CONTENT_ID)?.focus()
  }
}

/**
 * A page's load error with a retry. The retry re-renders the Server Components
 * (router.refresh, or an error boundary's retry; no full reload) and refuses presses until the new render is in;
 * aria-disabled, not disabled, so the pressed button keeps keyboard focus. Each attempt
 * remounts the alert, so a failed retry is announced again. No retry when it cannot help.
 * When a retry removes the button (the page loads, or the error turns final), focus moves
 * to the main content instead of dropping to the body, unless the shopper moved it elsewhere.
 */
export function PageErrorState({
  children,
  retryable,
  retry,
}: {
  children: React.ReactNode
  retryable: boolean
  /** An error boundary's retry; without it the retry refreshes the route. */
  retry?: () => void
}) {
  const router = useRouter()
  const t = useTranslations('common')
  const [isPending, startTransition] = useTransition()
  const [attempt, setAttempt] = useState(0)
  const retried = useRef(false)

  // A retry that ends in a final error drops the button: hand focus to the main content.
  useEffect(() => {
    if (isPending) {
      return
    }
    if (retried.current && !retryable) {
      focusMainContent()
    }
    retried.current = false
  }, [isPending, retryable])

  // A retry that loads the page unmounts this state: hand focus to the main content.
  useEffect(
    () => () => {
      if (retried.current) {
        focusMainContent()
      }
    },
    []
  )

  if (!retryable) {
    return <ErrorDisplay centered>{children}</ErrorDisplay>
  }

  return (
    <div className='flex flex-col items-center gap-6'>
      <ErrorDisplay
        key={attempt}
        centered
      >
        {children}
      </ErrorDisplay>
      <Button
        type='button'
        variant='secondary'
        scheme='black'
        aria-disabled={isPending}
        aria-busy={isPending}
        onClick={() => {
          if (!isPending) {
            retried.current = true
            startTransition(() => {
              setAttempt((a) => a + 1)
              if (retry) {
                retry()
              } else {
                router.refresh()
              }
            })
          }
        }}
      >
        {isPending ? t('retrying') : t('retry')}
      </Button>
      <p
        role='status'
        className='sr-only'
      >
        {isPending ? t('retrying') : null}
      </p>
    </div>
  )
}
