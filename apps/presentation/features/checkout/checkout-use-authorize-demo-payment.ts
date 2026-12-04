'use client'

import { useCheckoutService } from './hooks/use-checkout-service'
import { checkoutKeys } from './checkout-keys'
import { useBffClientMutation } from '@/lib/bff/utils/mutations'

/** Records the demo provider's authorization of the cart's payment. */
export function useAuthorizeDemoPayment() {
  const { checkoutService } = useCheckoutService()

  const mutation = useBffClientMutation({
    mutationKey: checkoutKeys.mutations.authorizeDemoPayment(),
    mutationFn: async (cartId: string): Promise<void> => {
      await checkoutService.authorizeDemoPayment(cartId)
    },
  })

  const authorizeDemoPayment = async (cartId: string): Promise<boolean> => {
    const result = await mutation.mutateAsync(cartId)
    return result.success
  }

  return { authorizeDemoPayment }
}
