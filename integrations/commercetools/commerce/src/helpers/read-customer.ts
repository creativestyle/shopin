import type { Customer } from '@commercetools/platform-sdk'
import { CustomerGoneError } from '@core/contracts/customer/customer'
import type { Client } from '@integrations/commercetools-core'
import { isNotFoundError } from './is-not-found-error'

/** The Boolean custom field that blocks a customer, read on whatever customer Type the project uses. */
export const BLOCKED_FIELD = 'blocked'

/** The customer itself is not found: a wrong project key also answers 404, with code General. */
const isMissingCustomer = (error: unknown) =>
  isNotFoundError(error) &&
  ((error as { body?: { errors?: { code?: unknown }[] } }).body?.errors?.some(
    (e) => e.code === 'ResourceNotFound'
  ) ??
    false)

/** The session's customer through `me()`; CustomerGoneError for one deleted, or blocked (the field `blocked`). */
export async function readCustomer(client: Client): Promise<Customer> {
  const { body } = await client
    .me()
    .get()
    .execute()
    .catch((error: unknown) => {
      throw isMissingCustomer(error)
        ? new CustomerGoneError({ cause: error })
        : error
    })
  if (body.custom?.fields?.[BLOCKED_FIELD] === true) {
    throw new CustomerGoneError()
  }
  return body
}
