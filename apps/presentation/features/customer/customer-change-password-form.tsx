'use client'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { FormField } from '@/components/ui/form-field'
import { PasswordInput } from '@/components/ui/inputs/password-input'
import { useChangePassword } from './hooks/use-change-password'
import { InvalidCurrentPasswordError } from './lib/invalid-current-password-error'
import { revalidateDependentField } from '@/lib/form-utils'
import { ChangeCustomerPasswordRequestSchema } from '@core/contracts/customer/customer'
import { PASSWORD_RULE_VALUES } from '@core/contracts/core/password'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslations } from 'next-intl'
import { FC } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

const ChangePasswordFormSchema = ChangeCustomerPasswordRequestSchema.extend({
  confirmNewPassword: z
    .string()
    .min(1, 'account.myAccount.changePassword.errors.confirmPasswordRequired'),
}).refine((data) => data.newPassword === data.confirmNewPassword, {
  message: 'account.myAccount.changePassword.errors.passwordsDoNotMatch',
  path: ['confirmNewPassword'],
})

type ChangePasswordFormData = z.infer<typeof ChangePasswordFormSchema>

export const ChangePasswordForm: FC = () => {
  const t = useTranslations('account.myAccount.changePassword')
  const tAccount = useTranslations('account')
  const { handlePasswordChange, isPasswordChangePending } = useChangePassword()

  const form = useForm<ChangePasswordFormData>({
    mode: 'onTouched',
    resolver: zodResolver(ChangePasswordFormSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    },
  })

  async function onSubmit(data: ChangePasswordFormData) {
    const result = await handlePasswordChange(
      {
        currentPassword: data.currentPassword,
        newPassword: data.newPassword,
      },
      {
        onSuccess: () => {
          form.reset()
        },
      }
    )

    if (
      !result.success &&
      result.error instanceof InvalidCurrentPasswordError
    ) {
      form.setError('currentPassword', {
        type: 'server',
        message: 'account.myAccount.changePassword.errors.wrongCurrentPassword',
      })
      form.setFocus('currentPassword')
    }
  }

  return (
    <Card
      scheme='gray'
      className='xl:w-1/2'
    >
      <h3 className='mb-4 text-lg font-bold'>{t('changePasswordTitle')}</h3>
      <p className='mb-6 text-sm text-gray-600'>
        {t('changePasswordDescription')}
      </p>
      <form
        method='post'
        onSubmit={form.handleSubmit(onSubmit)}
        className='space-y-4'
      >
        <FormField
          name='currentPassword'
          control={form.control}
          render={({ field, validationState }) => (
            <PasswordInput
              {...field}
              id='currentPassword'
              label={t('currentPassword')}
              required
              autoComplete='current-password'
              validationState={validationState}
            />
          )}
        />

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
                revalidateDependentField(form, 'confirmNewPassword')
              }}
              id='newPassword'
              label={t('newPassword')}
              required
              autoComplete='new-password'
              validationState={validationState}
            />
          )}
        />

        <FormField
          name='confirmNewPassword'
          control={form.control}
          render={({ field, validationState }) => (
            <PasswordInput
              {...field}
              id='confirmNewPassword'
              label={t('confirmNewPassword')}
              required
              autoComplete='new-password'
              validationState={validationState}
            />
          )}
        />

        <div className='flex gap-2'>
          <Button
            type='submit'
            className='w-full'
            disabled={isPasswordChangePending || !form.formState.isDirty}
          >
            {isPasswordChangePending ? t('saving') : t('submitButtonLabel')}
          </Button>
        </div>
      </form>
    </Card>
  )
}
