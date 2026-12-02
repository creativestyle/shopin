'use client'

import { PaymentDemo } from '@integrations/mock-psp'
import { useAuthorizeDemoPayment } from '@/features/checkout/checkout-use-authorize-demo-payment'

export function MockedPaymentStep() {
  const { authorizeDemoPayment } = useAuthorizeDemoPayment()
  return <PaymentDemo onPayNow={authorizeDemoPayment} />
}
