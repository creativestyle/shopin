import { hasStatusCode } from './has-status-code'

interface CommercetoolsErrorBody {
  body?: {
    errors?: Array<{ code?: string; typeId?: string }>
  }
}

/** Commercetools refusing a line because the product is gone, has no price for the cart, or is not in its store. */
export function isProductNotSoldError(error: unknown): boolean {
  if (!hasStatusCode(error) || error.statusCode !== 400) {
    return false
  }

  const errors = (error as CommercetoolsErrorBody).body?.errors

  return (
    errors?.some(
      (e) =>
        e.code === 'MatchingPriceNotFound' ||
        e.code === 'ProductPresenceError' ||
        (e.code === 'ReferencedResourceNotFound' && e.typeId === 'product')
    ) ?? false
  )
}
