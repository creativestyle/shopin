import { z } from 'zod'

/** A line the platform refused to order for stock, with how many there are, at most CART_LINE_ITEM_MAX_QUANTITY. */
export const OutOfStockLineSchema = z.object({
  lineItemId: z.string(),
  availableQuantity: z.number().int().nonnegative(),
})

export type OutOfStockLine = z.infer<typeof OutOfStockLineSchema>

/**
 * The response of the 422 (UnprocessableEntityException) `PaidOrderService.createOrder` throws when lines ask for
 * more than their stock: a refusal for good like any other.
 */
export const OrderOutOfStockResponseSchema = z.object({
  reason: z.literal('outOfStock'),
  details: z.object({ lines: z.array(OutOfStockLineSchema).min(1) }),
})

/** The response to throw an UnprocessableEntityException with, for these lines. */
export const orderOutOfStockResponse = (lines: readonly OutOfStockLine[]) => ({
  statusCode: 422,
  message: 'The cart cannot be ordered',
  reason: 'outOfStock' as const,
  details: { lines: [...lines] },
})

/** The lines an order was refused for, from its exception's `getResponse()`; undefined for any other refusal. */
export function outOfStockLines(
  response: unknown
): OutOfStockLine[] | undefined {
  const parsed = OrderOutOfStockResponseSchema.safeParse(response)
  return parsed.success ? parsed.data.details.lines : undefined
}
