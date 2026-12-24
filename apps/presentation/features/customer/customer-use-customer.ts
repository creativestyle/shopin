'use client'

import { useQuery } from '@tanstack/react-query'
import { useCustomerService } from './hooks/use-customer-service'
import { customerKeys } from './customer-keys'
import { HttpError } from '@/lib/error-utils'

/**
 * Hook for customer data (logged-in user profile).
 * Returns customer, loading state, and isLoggedIn.
 * `refetchOnMount: 'always'` reads the customer again on mount whatever is cached; `isFetchedAfterMount` says it has.
 */
export function useCustomer({
  refetchOnMount,
}: { refetchOnMount?: 'always' } = {}) {
  const { customerService } = useCustomerService()

  const queryFn = async () => {
    return await customerService.getCurrentCustomer()
  }

  const {
    data: customer,
    isLoading,
    error,
    refetch,
    isFetchedAfterMount,
  } = useQuery({
    queryKey: customerKeys.me(),
    queryFn,
    ...(refetchOnMount && { refetchOnMount }),
    retry: (failureCount, error) => {
      if (HttpError.isAuthError(error)) {
        return false
      }
      return failureCount < 1
    },
    retryDelay: 1000,
    staleTime: 30 * 1000,
    gcTime: 60 * 1000,
  })

  return {
    customer: customer ?? undefined,
    isLoading,
    error,
    isLoggedIn: !!customer,
    refetch,
    isFetchedAfterMount,
  }
}
