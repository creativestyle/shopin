import { z } from 'zod'
import { BasicPriceResponseSchema } from '../core/basic-price'

export const RETURN_REASONS = [
  'doesNotFit',
  'notAsExpected',
  'damaged',
  'wrongItem',
  'changedMind',
] as const

export const ReturnReasonSchema = z.enum(RETURN_REASONS)

export type ReturnReason = z.infer<typeof ReturnReasonSchema>

/** Where a returned item stands: announced, back at the warehouse, then refunded or not. */
export const ReturnItemStatusSchema = z.enum([
  'requested',
  'received',
  'refunded',
  'notRefunded',
])

export type ReturnItemStatus = z.infer<typeof ReturnItemStatusSchema>

/** An order line, or part of it, the customer sent back: `lineItemId` names one of the order's `lineItems`. */
export const ReturnItemResponseSchema = z.object({
  id: z.string(),
  lineItemId: z.string(),
  quantity: z.number().int().positive(),
  // None for a reason given outside the storefront
  reason: ReturnReasonSchema.optional(),
  status: ReturnItemStatusSchema,
  createdAt: z.string(),
})

export type ReturnItemResponse = z.infer<typeof ReturnItemResponseSchema>

export const MAX_RETURN_LINES = 100

export const CreateReturnRequestSchema = z.object({
  items: z
    .array(
      z.object({
        lineItemId: z.string().min(1).max(256),
        quantity: z.number().int().positive().max(9999),
      })
    )
    .min(1)
    .max(MAX_RETURN_LINES)
    .refine(
      (items) =>
        new Set(items.map((item) => item.lineItemId)).size === items.length,
      { message: 'Each line once' }
    ),
  reason: ReturnReasonSchema,
})

export type CreateReturnRequest = z.infer<typeof CreateReturnRequestSchema>

/** What one line of a delivered order can still be returned: 0 once returned in full or past its window. */
export const ReturnableLineResponseSchema = z.object({
  lineItemId: z.string(),
  returnableQuantity: z.number().int().nonnegative(),
  // The last return day of the line's latest delivery (YYYY-MM-DD); the window closes once it has ended everywhere
  returnUntil: z.iso.date(),
  // Some of the line came in a delivery whose window is still open
  windowOpen: z.boolean(),
})

export type ReturnableLineResponse = z.infer<
  typeof ReturnableLineResponseSchema
>

/** A delivered order's return terms, set by the BFF while returns are on: the window, the cost and each line. */
export const ReturnOptionsResponseSchema = z.object({
  windowDays: z.number().int().positive(),
  cost: BasicPriceResponseSchema,
  lines: z.array(ReturnableLineResponseSchema),
})

export type ReturnOptionsResponse = z.infer<typeof ReturnOptionsResponseSchema>

/** The returns terms the product page promises, for the request's currency. */
export const ReturnPolicyResponseSchema = z.object({
  windowDays: z.number().int().positive(),
  cost: BasicPriceResponseSchema,
})

export type ReturnPolicyResponse = z.infer<typeof ReturnPolicyResponseSchema>

const CurrencySchema = z.string().regex(/^[A-Z]{3}$/)
const MinorUnitsSchema = z.number().int().nonnegative()

/** The shop config's `returns`: on or off, days after a delivery, cost per currency and per country (minor units). */
export const ReturnsSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  windowDays: z.number().int().positive().max(365),
  cost: z.record(CurrencySchema, MinorUnitsSchema),
  costByCountry: z
    .record(
      z.string().regex(/^[A-Z]{2}$/),
      z.strictObject({ amount: MinorUnitsSchema, currency: CurrencySchema })
    )
    .optional(),
})

export type ReturnsSettings = z.infer<typeof ReturnsSettingsSchema>

/** Refusals of a return request the storefront explains; the BFF answers each with 400 and the code. */
export const RETURN_NOT_DELIVERED_CODE = 'RETURN_NOT_DELIVERED'
export const RETURN_QUANTITY_EXCEEDED_CODE = 'RETURN_QUANTITY_EXCEEDED'
export const RETURN_WINDOW_CLOSED_CODE = 'RETURN_WINDOW_CLOSED'

export const RETURN_ERROR_CODES = [
  RETURN_NOT_DELIVERED_CODE,
  RETURN_QUANTITY_EXCEEDED_CODE,
  RETURN_WINDOW_CLOSED_CODE,
] as const

export type ReturnErrorCode = (typeof RETURN_ERROR_CODES)[number]
