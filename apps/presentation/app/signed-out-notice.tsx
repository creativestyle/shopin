'use client'

import { useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import { addToast } from '@/components/ui/toast'
import { onSignedOut } from '@/lib/bff/utils/signed-out'
import { forgetSignedInCustomer } from './query-provider'

/** One toast however many requests answer signed out at once */
export const SIGNED_OUT_TOAST_ID = 'signed-out'

/** When the BFF ends the sign-in: forgets the customer's data, as sign-out does, and says so in a toast. */
export function SignedOutNotice() {
  const t = useTranslations('account.signIn')
  const queryClient = useQueryClient()

  useEffect(
    () =>
      onSignedOut(() => {
        forgetSignedInCustomer(queryClient)
        addToast({
          id: SIGNED_OUT_TOAST_ID,
          type: 'info',
          children: t('signedOut'),
        })
      }),
    [queryClient, t]
  )

  return null
}
