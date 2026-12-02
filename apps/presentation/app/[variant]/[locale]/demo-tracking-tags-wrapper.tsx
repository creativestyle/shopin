'use client'

import { demo } from '@/lib/demo.generated'
import { useConsentGate } from '@/features/cookie-consent/consent-gate'
import { useConsent } from '@/features/cookie-consent/use-consent'

export function DemoTrackingTagsWrapper() {
  const { isReady } = useConsent()
  const analytics = useConsentGate('analytics')
  const marketing = useConsentGate('marketing')
  // Demo only: a shop has no sample tracking tags
  const MockTrackingTags = demo?.components.TrackingTags
  if (!MockTrackingTags) {
    return null
  }
  return (
    <MockTrackingTags
      ready={isReady}
      analytics={analytics}
      marketing={marketing}
    />
  )
}
