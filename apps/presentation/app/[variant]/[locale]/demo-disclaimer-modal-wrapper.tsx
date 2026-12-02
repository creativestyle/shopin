'use client'

import { demo } from '@/lib/demo.generated'
import { useIsLegalRoute } from '@/hooks/use-is-legal-route'
import { useConsent } from '@/features/cookie-consent/use-consent'

export function DemoDisclaimerModalWrapper() {
  const isLegalRoute = useIsLegalRoute()
  const { isReady, isBannerVisible } = useConsent()
  // Demo only; and wait for the cookie banner so the two blocking modals never stack.
  const DemoDisclaimerModal = demo?.components.DisclaimerModal
  if (!DemoDisclaimerModal || isLegalRoute || !isReady || isBannerVisible) {
    return null
  }
  return <DemoDisclaimerModal />
}
