'use client'

import { useTranslations } from 'next-intl'
import { PageErrorState } from '@/components/page-error-state'
import { StandardContainer } from '@/components/ui/standard-container'

/** A content page the BFF could not answer for: a 500, never cached, in the shop's frame. */
export default function ContentPageError({
  retry,
}: {
  error: unknown
  retry: () => void
}) {
  const t = useTranslations('common')
  return (
    <StandardContainer className='flex flex-col items-center gap-4 p-8 text-center'>
      <h1 className='text-2xl font-bold md:text-3xl'>
        {t('pageLoadErrorTitle')}
      </h1>
      <PageErrorState
        retryable
        retry={retry}
      >
        {t('errors.internalServerError')}
      </PageErrorState>
    </StandardContainer>
  )
}
