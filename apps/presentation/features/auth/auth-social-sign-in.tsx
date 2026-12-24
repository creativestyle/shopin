'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import type { SocialProvider } from '@core/contracts/auth/social-sign-in'
import { Link } from '@/lib/navigation'
import { Button } from '@/components/ui/button'
import { Toast } from '@/components/ui/toast'
import { useStoreConfig } from '@/features/store-config/store-config-provider'
import { HttpError } from '@/lib/error-utils'
import { getReturnTo } from '@/lib/return-to'
import { useStartSocialSignIn } from './hooks/use-social-sign-in'
import { openProviderPage } from './lib/provider-page'
import { rememberSocialSignInReturnTo } from './lib/social-sign-in-return-to'

/**
 * "Continue with …" for each social provider the auth integration declares, none without; each sends the shopper
 * to its provider, who returns them to the sign-in return page, then to `returnTo` (else the page's own returnTo).
 * With `terms`, a sign-up: a provider's account is made without the form's checkbox, so the terms are named here.
 */
export function SocialSignIn({
  returnTo,
  terms = false,
}: {
  returnTo?: string
  terms?: boolean
}) {
  const t = useTranslations('account.socialSignIn')
  const tSignIn = useTranslations('account.signIn')
  const tSignUp = useTranslations('account.signUp')
  const { storeConfig } = useStoreConfig()
  const searchParams = useSearchParams()
  const { startSocialSignInMutation } = useStartSocialSignIn()
  const [starting, setStarting] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Back from the provider's page to this one kept in the browser's cache: the buttons work again
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setStarting(null)
      }
    }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [])

  // A store config cached before the BFF declared providers has none
  const providers = storeConfig.socialProviders ?? []
  if (!providers.length) {
    return null
  }

  async function start(provider: SocialProvider) {
    if (starting) {
      return
    }
    setError(null)
    setStarting(provider.id)
    const result = await startSocialSignInMutation.mutateAsync(provider.id)
    if (!result.success) {
      setStarting(null)
      setError(
        HttpError.isTooManyRequestsError(result.error)
          ? tSignIn('errors.tooManyRequests')
          : t('errors.startFailed', { provider: provider.name })
      )
      return
    }
    rememberSocialSignInReturnTo(returnTo ?? getReturnTo(searchParams))
    openProviderPage(result.data.url)
  }

  return (
    <div className='flex w-full flex-col gap-4'>
      <div className='flex items-center gap-3 text-sm text-gray-700'>
        <span
          aria-hidden='true'
          className='h-px flex-1 bg-gray-200'
        />
        {t('or')}
        <span
          aria-hidden='true'
          className='h-px flex-1 bg-gray-200'
        />
      </div>
      {/* Mounted empty, so a refusal filling it is announced */}
      <div className={error ? 'w-full' : 'sr-only'}>
        <Toast
          type='error'
          withCloseButton={false}
          withIcon={false}
          className='max-w-full sm:max-w-full'
        >
          {error}
        </Toast>
      </div>
      <ul className='flex flex-col gap-3'>
        {providers.map((provider) => (
          <li key={provider.id}>
            <Button
              type='button'
              variant='secondary'
              scheme='black'
              className='w-full'
              aria-disabled={starting ? true : undefined}
              aria-busy={starting === provider.id ? true : undefined}
              onClick={() => start(provider)}
            >
              {provider.logo && (
                // The provider's mark, from any host or a data: URL; the name beside it says what it is
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={provider.logo}
                  alt=''
                  width={20}
                  height={20}
                  className='size-5 object-contain'
                />
              )}
              {starting === provider.id
                ? t('redirecting', { provider: provider.name })
                : t('continueWith', { provider: provider.name })}
            </Button>
          </li>
        ))}
      </ul>
      {terms && (
        <p className='text-sm/[1.6] text-gray-700'>
          {t('termsPrefix')}
          <Link
            href='/terms'
            className='underline'
            target='_blank'
          >
            {tSignUp('termsLink')}
          </Link>
          {t('termsMiddle')}
          <Link
            href='/privacy'
            className='underline'
            target='_blank'
          >
            {tSignUp('privacyLink')}
          </Link>
          {t('termsSuffix')}
        </p>
      )}
    </div>
  )
}
