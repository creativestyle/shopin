'use client'

import { FC, useEffect, useId, useRef } from 'react'
import { useTranslations } from 'next-intl'

export const ForgotPasswordSuccess: FC = () => {
  const t = useTranslations('account.forgotPassword')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const descriptionId = useId()

  // The form's button is gone: focus moves here so screen readers read the confirmation
  useEffect(() => {
    headingRef.current?.focus()
  }, [])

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
