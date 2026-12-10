'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ErrorDisplay } from '@/components/ui/error-display'

/**
 * A page's load error with a retry. The retry re-renders the Server Components
 * (router.refresh, no full reload) and refuses presses until the new render is in;
 * aria-disabled, not disabled, so the pressed button keeps keyboard focus.
 */
export function PageErrorState({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const t = useTranslations('common')
  const [isPending, startTransition] = useTransition()

  return (
    <div className='flex flex-col items-center gap-6'>
      <ErrorDisplay centered>{children}</ErrorDisplay>
      <Button
        type='button'
        variant='secondary'
        scheme='black'
        aria-disabled={isPending}
        aria-busy={isPending}
        onClick={() => {
          if (!isPending) {
            startTransition(() => router.refresh())
          }
        }}
      >
        {t('retry')}
      </Button>
    </div>
  )
}
