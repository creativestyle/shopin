'use client'

import { useBffClientMutation } from '@/lib/bff/utils/mutations'
import { authMutationKeys } from '../auth-keys'
import { useAuthService } from './use-auth-service'

/** Starts a social sign-in: answers the provider's page to send the shopper to. The caller says what failed. */
export function useStartSocialSignIn() {
  const { authService } = useAuthService()

  const startSocialSignInMutation = useBffClientMutation({
    mutationKey: authMutationKeys.startSocialSignIn(),
    errorMessage: null,
    mutationFn: (provider: string) => authService.startSocialSignIn(provider),
  })

  return { startSocialSignInMutation }
}

/** Signs in with the provider's answer; cache invalidation as at a password sign-in. The caller says what failed. */
export function useCompleteSocialSignIn() {
  const { authService } = useAuthService()

  const completeSocialSignInMutation = useBffClientMutation({
    mutationKey: authMutationKeys.socialSignIn(),
    errorMessage: null,
    mutationFn: ({
      provider,
      params,
    }: {
      provider: string
      params: Record<string, string>
    }) => authService.completeSocialSignIn(provider, params),
  })

  return { completeSocialSignInMutation }
}
