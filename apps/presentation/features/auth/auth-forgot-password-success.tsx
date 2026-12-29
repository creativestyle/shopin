'use client'

import { FC, useId } from 'react'
import { useTranslations } from 'next-intl'
import { useFocusOnMount } from '@/hooks/use-focus-on-mount'

export const ForgotPasswordSuccess: FC = () => {
  const t = useTranslations('account.forgotPassword')
  // The form's button is gone: focus moves here so screen readers read the confirmation
  const headingRef = useFocusOnMount<HTMLHeadingElement>()
  const descriptionId = useId()

  return (
    <div className='flex w-full flex-col gap-4'>
      <h1
        ref={headingRef}
        tabIndex={-1}
        aria-describedby={descriptionId}
        className='w-full text-center text-2xl/[1.1] font-normal text-gray-950 outline-none sm:text-left'
      >
        {t('successTitle')}
      </h1>
      <p
        id={descriptionId}
        className='w-full text-center text-base/[1.6] font-normal text-gray-700 sm:text-left'
      >
        {t('successDescription')}
      </p>
    </div>
  )
}
