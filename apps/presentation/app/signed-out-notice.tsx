'use client'

import { useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'
import { addToast } from '@/components/ui/toast'
import { onSignedOut } from '@/lib/bff/utils/signed-out'
import { focusFellToPage } from '@/lib/focus'
import { forgetSignedInCustomer } from './query-provider'

/** One toast however many requests answer signed out at once */
export const SIGNED_OUT_TOAST_ID = 'signed-out'

/** Long enough for the page to drop the customer's views and redirect */
const FOCUS_RESCUE_MS = 10_000

/** Until it stops: focus that falls to the page goes to the main content, as PageErrorState hands it on. */
function rescueFocus(): () => void {
  const observer = new MutationObserver(() => {
    if (focusFellToPage()) {
      document.getElementById(MAIN_CONTENT_ID)?.focus()
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })
  const timer = setTimeout(() => observer.disconnect(), FOCUS_RESCUE_MS)
  return () => {
    clearTimeout(timer)
    observer.disconnect()
  }
}

/** When the BFF ends the sign-in: forgets the customer's data, as sign-out does, and says so in a toast. */
export function SignedOutNotice() {
  const t = useTranslations('account.signIn')
  const queryClient = useQueryClient()

  useEffect(() => {
    let stopRescue: (() => void) | undefined
    const unsubscribe = onSignedOut(() => {
      // focus already on the page stays there: only focus in what the sign-out unmounts is handed on
      const focused = !focusFellToPage()
      forgetSignedInCustomer(queryClient)
      addToast({
        id: SIGNED_OUT_TOAST_ID,
        type: 'info',
        children: t('signedOut'),
      })
      if (focused) {
        stopRescue?.()
        stopRescue = rescueFocus()
      }
    })
    return () => {
      unsubscribe()
      stopRescue?.()
    }
  }, [queryClient, t])

  return null
}
