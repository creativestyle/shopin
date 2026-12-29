'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { useFocusOnMount } from '@/hooks/use-focus-on-mount'
// TODO: Remove once email service provider is configured.
import { TemporaryVerifyEmailButton } from './auth-temporary-verify-email-button'

interface RegistrationSuccessProps {
  /** Verify-email link. Page is responsible for building the URL. */
  verifyEmailHref: string
}

export function RegistrationSuccess({
  verifyEmailHref,
}: RegistrationSuccessProps) {
  const t = useTranslations('account.registrationSuccess')
  // The form's button is gone: focus moves here so screen readers read the confirmation
  const headingRef = useFocusOnMount<HTMLHeadingElement>()
  const descriptionId = useId()

  return (
    <div className='flex w-full flex-col content-stretch gap-6'>
      <div className='flex w-full flex-col gap-4'>
        <h1
          ref={headingRef}
          tabIndex={-1}
          aria-describedby={descriptionId}
          className='text-xl font-normal text-gray-950 outline-none'
        >
          {t('title')}
        </h1>
        <p
          id={descriptionId}
          className='text-base text-gray-700'
        >
          {t('description')}
        </p>
      </div>

      <div className='flex w-full flex-col gap-4'>
        <TemporaryVerifyEmailButton
          href={verifyEmailHref}
          label={t('confirmButton')}
        />
      </div>
    </div>
  )
}
