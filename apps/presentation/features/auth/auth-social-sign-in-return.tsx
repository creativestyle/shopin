'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Link, useRouter } from '@/lib/navigation'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { Toast, addToast } from '@/components/ui/toast'
import { useStoreConfig } from '@/features/store-config/store-config-provider'
import { HttpError } from '@/lib/error-utils'
import { setReturnTo } from '@/lib/return-to'
import { useCompleteSocialSignIn } from './hooks/use-social-sign-in'
import {
  readSocialSignInReturnTo,
  rememberSocialSignInReturnTo,
} from './lib/social-sign-in-return-to'

/**
 * The shopper back from a social provider: the BFF signs the provider's answer in. Signed in, it goes where the
 * sign-in started from asked, else to the account; refused, it says why, with the way back to sign-in.
 */
export function SocialSignInReturn({ provider }: { provider: string }) {
  const t = useTranslations('account.socialSignIn')
  const tSignIn = useTranslations('account.signIn')
  const tSignUp = useTranslations('account.signUp')
  const router = useRouter()
  const searchParams = useSearchParams()
  const { storeConfig } = useStoreConfig()
  const { completeSocialSignInMutation } = useCompleteSocialSignIn()
  const [error, setError] = useState<string | null>(null)
  const [signInHref, setSignInHref] = useState('/sign-in')
  // The answer signs in once: an effect run again (Strict Mode) must not send it a second time
  const sent = useRef(false)
  const name =
    (storeConfig.socialProviders ?? []).find(({ id }) => id === provider)
      ?.name ?? provider

  const complete = useEffectEvent(async () => {
    // Kept until signed in: a reload after a failure still knows where to go
    const returnTo = readSocialSignInReturnTo()
    const result = await completeSocialSignInMutation.mutateAsync({
      provider,
      params: Object.fromEntries(searchParams),
    })
    if (result.success && result.data.success) {
      rememberSocialSignInReturnTo(null)
      addToast({ type: 'success', children: tSignIn('success') })
      router.replace(returnTo ?? '/account')
      return
    }
    const query = new URLSearchParams()
    setReturnTo(query, returnTo)
    setSignInHref(query.size ? `/sign-in?${query}` : '/sign-in')
    setError(
      !result.success
        ? HttpError.isTooManyRequestsError(result.error)
          ? tSignIn('errors.tooManyRequests')
          : t('errors.failed', { provider: name })
        : result.data.statusCode === 409
          ? t('errors.accountExists')
          : t('errors.failed', { provider: name })
    )
  })

  useEffect(() => {
    if (!sent.current) {
      sent.current = true
      void complete()
    }
  }, [])

  return (
    <div className='flex w-full flex-col items-center gap-6 text-center'>
      {!error && (
        <div className='flex flex-col items-center gap-4'>
          <LoadingSpinner className='size-8' />
          <p className='text-sm text-gray-600'>
            {t('signingIn', { provider: name })}
          </p>
        </div>
      )}
      {/* Mounted empty, so the refusal filling it is announced */}
      <div className={error ? 'w-full text-left' : 'sr-only'}>
        <Toast
          type='error'
          withCloseButton={false}
          withIcon={false}
          className='max-w-full sm:max-w-full'
        >
          {error}
        </Toast>
      </div>
      {error && (
        <Link
          href={signInHref}
          className='text-sm text-gray-700 underline hover:text-gray-950'
        >
          {tSignUp('backToSignIn')}
        </Link>
      )}
    </div>
  )
}
