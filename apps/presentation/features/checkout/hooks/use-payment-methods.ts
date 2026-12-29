'use client'

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCheckoutService } from './use-checkout-service'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { PaymentMethodsResponse } from '@core/contracts/cart/payment-method'
import { paymentMethodsKeys } from '../checkout-keys'

export { paymentMethodsKeys }

/** The methods offered for the cart: asked again when its billing country or total changes. */
export function usePaymentMethods(cart?: CartResponse | null) {
  const { checkoutService } = useCheckoutService()
  const total = cart?.grandTotal

  return useQuery({
    queryKey: [
      ...paymentMethodsKeys.all,
      cart?.billingAddress?.country,
      total?.currency,
      total?.discountedPriceInCents ?? total?.regularPriceInCents,
    ],
    queryFn: async (): Promise<PaymentMethodsResponse> => {
      return await checkoutService.getPaymentMethods()
    },
    enabled: !!cart?.id,
    // The last list stays while a changed cart asks again
    placeholderData: keepPreviousData,
  })
}
