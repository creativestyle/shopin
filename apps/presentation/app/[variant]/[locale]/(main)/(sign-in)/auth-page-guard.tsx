'use client'

import { useSearchParams } from 'next/navigation'
import { useCustomer } from '@/features/customer/customer-use-customer'
import { RedirectWhen } from '@/components/redirect-when'
import { getReturnTo } from '@/lib/return-to'

interface AuthPageGuardProps {
  children: React.ReactNode
  /** Server already confirmed a guest: render children while the client check loads. */
  isVerifiedOnServer?: boolean
}

/**
 * For auth pages (sign-in, sign-up): redirect when already logged in.
 * Destination comes from the returnTo param, falling back to the account overview.
 */
export function AuthPageGuard({
  children,
  isVerifiedOnServer = false,
}: AuthPageGuardProps) {
  const searchParams = useSearchParams()
  // The server saw a guest: a customer cached before (signed out since) counts only once read again
  const { isLoggedIn, isLoading, isFetchedAfterMount } = useCustomer(
    isVerifiedOnServer ? { refetchOnMount: 'always' } : undefined
  )
  const redirectTo = getReturnTo(searchParams) ?? '/account'

  return (
    <RedirectWhen
      when={isLoggedIn && (!isVerifiedOnServer || isFetchedAfterMount)}
      redirectTo={redirectTo}
      isLoading={isLoading && !isVerifiedOnServer}
    >
      {children}
    </RedirectWhen>
  )
}
