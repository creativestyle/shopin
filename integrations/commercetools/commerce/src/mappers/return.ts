import {
  ReturnReasonSchema,
  type ReturnItemResponse,
  type ReturnItemStatus,
} from '@core/contracts/order/return'
import type { ReturnInfoApiResponse } from '../schemas/order'

type ReturnItemApi = ReturnInfoApiResponse['items'][number]

/** The payment state once it is decided, else where the parcel is: Advised is requested, any later one received. */
function status({
  shipmentState,
  paymentState,
}: ReturnItemApi): ReturnItemStatus {
  if (paymentState === 'Refunded') {
    return 'refunded'
  }
  if (paymentState === 'NotRefunded') {
    return 'notRefunded'
  }
  return shipmentState === 'Advised' ? 'requested' : 'received'
}

/** The order's returned lines among `lineItemIds` (no custom lines); the reason is the storefront's, kept as the comment. */
export function mapReturnItems(
  returnInfo: ReturnInfoApiResponse[] | undefined,
  lineItemIds: ReadonlySet<string>
): ReturnItemResponse[] {
  return (returnInfo ?? []).flatMap((info) =>
    info.items.flatMap((item) =>
      item.lineItemId && lineItemIds.has(item.lineItemId) && item.quantity > 0
        ? [
            {
              id: item.id,
              lineItemId: item.lineItemId,
              quantity: item.quantity,
              reason: ReturnReasonSchema.safeParse(item.comment).data,
              status: status(item),
              createdAt: item.createdAt,
            },
          ]
        : []
    )
  )
}
