'use client'

import { FC, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { Link } from '@/lib/navigation'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { PasswordInput } from '@/components/ui/inputs/password-input'
import { ResetPasswordRequestSchema } from '@core/contracts/auth/reset-password'
import { PASSWORD_RULE_VALUES } from '@core/contracts/core/password'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Toast } from '@/components/ui/toast'
import { HttpError } from '@/lib/error-utils'
import { revalidateDependentField } from '@/lib/form-utils'
import { useResetPassword } from './hooks/use-reset-password'
import { isSignInUnavailable } from './lib/error-translations'
import { z } from 'zod'
import { ErrorDisplay } from '@/components/ui/error-display'

const ResetPasswordFormSchema = ResetPasswordRequestSchema.omit({
  tokenValue: true,
})
  .extend({
    confirmPassword: z
      .string()
      .min(1, 'account.resetPassword.errors.confirmPasswordRequired'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'account.resetPassword.errors.passwordsDoNotMatch',
    path: ['confirmPassword'],
  })

type ResetPasswordFormData = z.infer<typeof ResetPasswordFormSchema>

interface ResetPasswordFormProps {
  onSuccess?: () => void
}

export const ResetPasswordForm: FC<ResetPasswordFormProps> = ({
  onSuccess,
}) => {
  const t = useTranslations('account.resetPassword')
  const tAccount = useTranslations('account')
  const searchParams = useSearchParams()
  const { resetPasswordMutation } = useResetPassword()
  const [formError, setFormError] = useState<
    | 'invalidToken'
    | 'expiredToken'
    | 'tooManyRequests'
    | 'accountsUnavailable'
    | 'generic'
    | null
  >(null)
  const token = searchParams.get('token')

  const form = useForm<ResetPasswordFormData>({
    mode: 'onTouched',
    resolver: zodResolver(ResetPasswordFormSchema),
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
    },
  })

  const isPending =
    form.formState.isSubmitting || resetPasswordMutation.isPending

  const onSubmit = async (data: ResetPasswordFormData) => {
    setFormError(null)
    const { confirmPassword, ...resetRequest } = data
    const result = await resetPasswordMutation.mutateAsync({
      ...resetRequest,
      tokenValue: token!,
    })

    if (!result.success) {
      setFormError(
        HttpError.isTooManyRequestsError(result.error)
          ? 'tooManyRequests'
          : 'generic'
      )
      return
    }

    if (!result.data.success) {
      if (isSignInUnavailable(result.data.statusCode)) {
        setFormError('accountsUnavailable')
      } else if (result.data.message === 'token_expired') {
        setFormError('expiredToken')
      } else if (result.data.message === 'token_invalid') {
        setFormError('invalidToken')
      } else {
        setFormError('generic')
      }
      return
    }

    onSuccess?.()
  }

  let tokenError = null
  if (!token) {
    tokenError = {
      message: t('errors.tokenRequired'),
      href: '/sign-in',
      label: t('backToSignIn'),
    }
  } else if (formError === 'expiredToken' || formError === 'invalidToken') {
    tokenError = {
      message: t(`errors.${formError}`),
      href: '/forgot-password',
      label: t('requestNewLink'),
    }
  }

  if (tokenError) {
    return (
      <div className='flex w-full flex-col items-center gap-4'>
        <ErrorDisplay
          className='text-center text-base'
          centered
        >
          {tokenError.message}
        </ErrorDisplay>
        <div className='my-4 w-full border-t border-gray-200' />
        <Link
          href={tokenError.href}
          className='text-center text-sm text-gray-700 underline transition-colors hover:text-gray-900'
        >
          {tokenError.label}
        </Link>
      </div>
    )
  }

  return (
    <div className='flex w-full flex-col content-stretch gap-6'>
      {!!formError && (
        <Toast
          type='error'
          withCloseButton={false}
          withIcon={false}
          className='max-w-full sm:max-w-full'
        >
          {formError === 'tooManyRequests' ||
          formError === 'accountsUnavailable'
            ? t(`errors.${formError}`)
            : t('errors.resetPasswordFailed')}
        </Toast>
      )}
      <form
        method='post'
        onSubmit={form.handleSubmit(onSubmit)}
        className='flex w-full flex-col content-stretch gap-6'
        noValidate
      >
        <FormField
          name='newPassword'
          control={form.control}
          description={tAccount('passwordHint', PASSWORD_RULE_VALUES)}
          errorValues={PASSWORD_RULE_VALUES}
          render={({ field, validationState }) => (
            <PasswordInput
              {...field}
              onChange={(e) => {
                field.onChange(e)
                revalidateDependentField(form, 'confirmPassword')
              }}
              id='newPassword'
              label={t('newPasswordLabel')}
              required
              autoComplete='new-password'
              validationState={validationState}
            />
          )}
        />

        <FormField
          name='confirmPassword'
          control={form.control}
          render={({ field, validationState }) => (
            <PasswordInput
              {...field}
              id='confirmPassword'
              label={t('confirmPasswordLabel')}
              required
              autoComplete='new-password'
              validationState={validationState}
            />
          )}
        />

        <Button
          type='submit'
          disabled={isPending}
          className='w-full uppercase'
        >
          {isPending ? t('submitting') : t('submitButton')}
        </Button>
      </form>
    </div>
  )
}
