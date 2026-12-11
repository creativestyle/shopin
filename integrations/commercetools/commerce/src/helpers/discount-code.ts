import {
  DiscountCodeError,
  type DiscountCodeErrorReason,
  type DiscountCodeResponse,
} from '@core/contracts/cart/cart'
import type { CartApiResponse } from '../schemas/cart'

type CartCodeReason = NonNullable<DiscountCodeResponse['reason']>

/** CT DiscountCodeState values that mean the code was not applied. */
const DISCOUNT_CODE_STATE_REASONS: Record<string, CartCodeReason> = {
  NotValid: 'outOfPeriod',
  NotActive: 'inactive',
  DoesNotMatchCart: 'notApplicable',
  MaxApplicationReached: 'usedUp',
  ApplicationStoppedByPreviousDiscount: 'notCombinable',
  ApplicationStoppedByGroupBestDeal: 'notCombinable',
}

/** Shared by the add path and the cart mapper, so both give the same reason. */
export function discountCodeReason(state: string): CartCodeReason {
  return DISCOUNT_CODE_STATE_REASONS[state] ?? 'notApplicable'
}

/** CT can accept the action and still not grant the discount; the state says so. */
export function findRejectedDiscountCode(
  cart: CartApiResponse,
  code: string
): { id: string; reason: DiscountCodeErrorReason } | undefined {
  const info = cart.discountCodes?.find(
    (entry) => entry.discountCode.obj?.code === code
  )

  if (!info || info.state === 'MatchesCart') {
    return undefined
  }

  return {
    id: info.discountCode.id,
    reason: discountCodeReason(info.state),
  }
}

/** Maps CT's DiscountCodeNonApplicable error to a DiscountCodeError; anything else is returned as is. */
export function toDiscountCodeError(error: unknown): unknown {
  const errors = (
    error as { body?: { errors?: { code?: string; reason?: string }[] } }
  )?.body?.errors

  const nonApplicable = errors?.find(
    (entry) => entry.code === 'DiscountCodeNonApplicable'
  )
  if (!nonApplicable) {
    return error
  }

  // The API names only DoesNotExist and TimeRangeNonApplicable; anything else, a switched-off code refused here
  // included, reads as not applicable (on the cart the same code reads as inactive)
  const reason = nonApplicable.reason
  return new DiscountCodeError(
    reason === 'DoesNotExist'
      ? 'invalid'
      : reason === 'TimeRangeNonApplicable'
        ? 'outOfPeriod'
        : 'notApplicable'
  )
}
