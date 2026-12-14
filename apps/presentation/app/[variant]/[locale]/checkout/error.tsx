'use client'

import { CheckoutError } from '@/features/checkout/checkout-error'

export default function Error({
  retry,
}: {
  error: unknown
  retry: () => void
}) {
  return <CheckoutError retry={retry} />
}
