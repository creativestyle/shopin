'use client'

import type { ComponentType } from 'react'
import type { PaymentPageProps } from '@core/contracts/cart/payment-method'
import { useAuthorizeDemoPayment } from '@/features/checkout/checkout-use-authorize-demo-payment'

/** The configured psp's payment page, passed in by the server page, with Pay Now wired to the BFF. */
export function PaymentStep({
  PaymentPage,
}: {
  PaymentPage: ComponentType<PaymentPageProps>
}) {
  const { authorizeDemoPayment } = useAuthorizeDemoPayment()
  return <PaymentPage onPayNow={authorizeDemoPayment} />
}
