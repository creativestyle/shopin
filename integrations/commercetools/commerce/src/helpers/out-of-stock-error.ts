import type { OutOfStockError } from '@commercetools/platform-sdk'
import { hasStatusCode } from './has-status-code'

interface CommercetoolsErrorBody {
  body?: {
    errors?: Array<Partial<Pick<OutOfStockError, 'code' | 'lineItems'>>>
  }
}

/** The ids of the lines commercetools refused to order for stock (`OutOfStock`); undefined for any other error. */
export function outOfStockLineIds(error: unknown): string[] | undefined {
  if (!hasStatusCode(error) || error.statusCode !== 400) {
    return undefined
  }
  const refused = ((error as CommercetoolsErrorBody).body?.errors ?? [])
    .filter((e) => e.code === 'OutOfStock')
    .flatMap((e) => e.lineItems ?? [])
  return refused.length > 0 ? [...new Set(refused)] : undefined
}
