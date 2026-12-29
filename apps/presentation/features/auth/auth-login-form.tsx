'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/lib/navigation'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { TextInput } from '@/components/ui/inputs/text-input'
import { PasswordInput } from '@/components/ui/inputs/password-input'
import {
  LoginRequestSchema,
  type LoginRequest,
} from '@core/contracts/auth/login'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Toast, addToast } from '@/components/ui/toast'
import { HttpError } from '@/lib/error-utils'
import { useLogin } from './hooks/use-login'
import { useResendVerificationEmail } from './hooks/use-resend-verification-email'
import { isSignInUnavailable } from './lib/error-translations'
// TODO: Remove once email service provider is configured.
import { TemporaryVerifyEmailButton } from './auth-temporary-verify-email-button'

interface LoginFormProps {
  onSuccess?: () => void
}

export function LoginForm({ onSuccess }: LoginFormProps) {
  const t = useTranslations('account.signIn')
  const { loginMutation } = useLogin()
  const { resendVerificationEmailMutation } = useResendVerificationEmail()
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [emailNotVerified, setEmailNotVerified] = useState(false)
  const [verifyEmailHref, setVerifyEmailHref] = useState<string | null>(null)
  const [resent, setResent] = useState(false)

  const form = useForm<LoginRequest>({
    mode: 'onTouched',
    resolver: zodResolver(LoginRequestSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  })

  const isPending = form.formState.isSubmitting || loginMutation.isPending

  async function onSubmit(data: LoginRequest) {
    // Emptied first, so a repeated refusal is announced again
    setErrorMessage(null)
    setEmailNotVerified(false)
    setVerifyEmailHref(null)
    setResent(false)
    const result = await loginMutation.mutateAsync(data)
    if (!result.success) {
      setErrorMessage(
        HttpError.isTooManyRequestsError(result.error)
          ? t('errors.tooManyRequests')
          : t('errors.loginFailed')
      )
      return
    }
    const response = result.data
    if (!response.success && response.errorTranslationKey) {
      setEmailNotVerified(
        response.errorTranslationKey === 'errors.emailNotVerified'
      )
      setErrorMessage(
        t(response.errorTranslationKey as Parameters<typeof t>[0])
      )
      return
    }

    addToast({
      type: 'success',
      children: t('success'),
    })
    onSuccess?.()
  }

  async function onResendVerificationEmail() {
    // The button stays focusable while sending, so a second press is refused here
    if (resendVerificationEmailMutation.isPending) {
      return
    }
    setResent(false)
    const email = form.getValues('email')
    const result = await resendVerificationEmailMutation.mutateAsync({ email })
    if (!result.success) {
      addToast({
        type: 'error',
        children: HttpError.isTooManyRequestsError(result.error)
          ? t('errors.tooManyRequests')
          : t('errors.resendFailed'),
      })
      return
    }
    // A refused answer resolves with success false (the BFF answers success to every address)
    if (!result.data.success) {
      addToast({
        type: 'error',
        children: isSignInUnavailable(result.data.statusCode)
          ? t('errors.accountsUnavailable')
          : t('errors.resendFailed'),
      })
      return
    }
    if (result.data.emailToken) {
      setVerifyEmailHref(
        `/sign-up/verify-email?token=${result.data.emailToken}`
      )
    }
    setResent(true)
  }

  return (
    <div className='flex w-full flex-col content-stretch gap-6'>
      {/* Mounted before any refusal or resend, so screen readers announce their messages when they appear */}
      <div className={errorMessage ? 'flex flex-col gap-3' : 'sr-only'}>
        <Toast
          type='error'
          withCloseButton={false}
          withIcon={false}
          className='max-w-full sm:max-w-full'
        >
          {errorMessage}
        </Toast>
        {emailNotVerified && (
          <Button
            type='button'
            variant='tertiary'
            size='auto'
            className='h-auto justify-start p-0 text-sm underline'
            // aria-disabled, not disabled, so the pressed button keeps keyboard focus
            aria-disabled={resendVerificationEmailMutation.isPending}
            aria-busy={resendVerificationEmailMutation.isPending}
            onClick={onResendVerificationEmail}
          >
            {resendVerificationEmailMutation.isPending
              ? t('resendPending')
              : t('resendButton')}
          </Button>
        )}
        <p
          role='status'
          className='text-sm text-gray-700 empty:-mt-3'
        >
          {emailNotVerified && resent ? t('resendSuccess') : null}
        </p>
        {emailNotVerified && verifyEmailHref && (
          <TemporaryVerifyEmailButton
            href={verifyEmailHref}
            label={t('verifyEmailButton')}
          />
        )}
      </div>
      <form
        method='post'
        onSubmit={(event) => {
          // The button stays focusable while signing in, so a second send is refused here
          if (isPending) {
            event.preventDefault()
            return
          }
          return form.handleSubmit(onSubmit)(event)
        }}
        className='flex w-full flex-col content-stretch gap-6'
        noValidate
      >
        <FormField
          name='email'
          control={form.control}
          render={({ field, validationState }) => (
            <TextInput
              {...field}
              id='email'
              type='email'
              inputMode='email'
              autoCapitalize='none'
              spellCheck={false}
              label={t('emailLabel')}
              required
              autoComplete='email'
              validationState={validationState}
            />
          )}
        />

        <FormField
          name='password'
          control={form.control}
          render={({ field, validationState }) => (
            <PasswordInput
              {...field}
              id='password'
              label={t('passwordLabel')}
              required
              autoComplete='current-password'
              validationState={validationState}
            />
          )}
        />

        <div className='flex justify-end'>
          <Link
            href='/forgot-password'
            className='text-sm text-gray-700 underline hover:text-gray-950'
          >
            {t('forgotPassword')}
          </Link>
        </div>

        <Button
          type='submit'
          // aria-disabled, not disabled, so the pressed button keeps keyboard focus
          aria-disabled={isPending}
          aria-busy={isPending}
          className='w-full'
        >
          {isPending ? t('signingIn') : t('signInButton')}
        </Button>
      </form>
    </div>
  )
}
