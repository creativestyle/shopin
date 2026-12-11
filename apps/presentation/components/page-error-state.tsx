'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ErrorDisplay } from '@/components/ui/error-display'

/**
 * A page's load error with a retry. The retry re-renders the Server Components
 * (router.refresh, no full reload) and refuses presses until the new render is in;
 * aria-disabled, not disabled, so the pressed button keeps keyboard focus. Each attempt
 * remounts the alert, so a failed retry is announced again. No retry when it cannot help.
 */
export function PageErrorState({
  children,
  retryable,
}: {
  children: React.ReactNode
  retryable: boolean
}) {
  const router = useRouter()
  const t = useTranslations('common')
  const [isPending, startTransition] = useTransition()
  const [attempt, setAttempt] = useState(0)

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
            startTransition(() => {
              setAttempt((a) => a + 1)
              router.refresh()
            })
          }
        }}
      >
        {isPending ? t('retrying') : t('retry')}
      </Button>
    </div>
  )
}
