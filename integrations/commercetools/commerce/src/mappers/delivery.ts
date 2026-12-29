import type {
  DeliveryResponse,
  ParcelResponse,
} from '@core/contracts/order/order'
import type { DeliveryApiResponse } from '../schemas/cart'

// Carrier name, lower case -> its tracking page; {trackingNumber} is replaced
const CARRIER_TRACKING_URLS: Record<string, string> = {
  dhl: 'https://www.dhl.com/global-en/home/tracking/tracking-parcel.html?submit=1&tracking-id={trackingNumber}',
  dpd: 'https://tracking.dpd.de/status/en_US/parcel/{trackingNumber}',
  ups: 'https://www.ups.com/track?tracknum={trackingNumber}',
  gls: 'https://gls-group.com/GROUP/en/parcel-tracking?match={trackingNumber}',
  fedex: 'https://www.fedex.com/fedextrack/?trknbr={trackingNumber}',
}

function trackingUrl(
  carrier: string | undefined,
  trackingNumber: string | undefined
): string | undefined {
  const pattern = carrier && CARRIER_TRACKING_URLS[carrier.trim().toLowerCase()]
  if (!pattern || !trackingNumber) {
    return undefined
  }
  return pattern.replace('{trackingNumber}', encodeURIComponent(trackingNumber))
}

function mapParcel({
  id,
  trackingData,
}: DeliveryApiResponse['parcels'][number]): ParcelResponse {
  const trackingNumber = trackingData?.trackingId || undefined
  const carrier = trackingData?.carrier || undefined
  return {
    id,
    trackingNumber,
    carrier,
    trackingUrl: trackingUrl(carrier, trackingNumber),
  }
}

/** The deliveries with their items among `lineItemIds` (no custom or empty lines) and their outgoing parcels. */
export function mapDeliveries(
  deliveries: DeliveryApiResponse[] | undefined,
  lineItemIds: ReadonlySet<string>,
  shippingKey?: string
): DeliveryResponse[] {
  return (deliveries ?? []).map((delivery) => ({
    id: delivery.id,
    createdAt: delivery.createdAt,
    ...(shippingKey && { shippingKey }),
    items: delivery.items
      .filter((item) => item.quantity > 0 && lineItemIds.has(item.id))
      .map((item) => ({ lineItemId: item.id, quantity: item.quantity })),
    parcels: delivery.parcels
      .filter((parcel) => !parcel.trackingData?.isReturn)
      .map(mapParcel),
  }))
}
