'use client'

import { PaymentPage } from '@/lib/integrations.generated'
import { useAuthorizeDemoPayment } from '@/features/checkout/checkout-use-authorize-demo-payment'

/** The configured psp's payment page, with Pay Now wired to the BFF. */
export function PaymentStep() {
  const { authorizeDemoPayment } = useAuthorizeDemoPayment()
  return PaymentPage ? <PaymentPage onPayNow={authorizeDemoPayment} /> : null
}
