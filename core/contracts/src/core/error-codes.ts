import {
  EMAIL_IN_USE_CODE,
  EMAIL_UNCHANGED_CODE,
  INVALID_CURRENT_PASSWORD_CODE,
} from '../customer/customer'
import { UNAVAILABLE_CODES } from '../capabilities/capabilities'
import { RETURN_ERROR_CODES } from '../order/return'
import { SIGNED_OUT_CODE } from '../auth/signed-out'

/**
 * Error codes the BFF may forward to the client. Any other `code` on an exception is dropped.
 */
export const PUBLIC_ERROR_CODES: ReadonlySet<string> = new Set([
  INVALID_CURRENT_PASSWORD_CODE,
  EMAIL_IN_USE_CODE,
  EMAIL_UNCHANGED_CODE,
  ...UNAVAILABLE_CODES,
  ...RETURN_ERROR_CODES,
  SIGNED_OUT_CODE,
])
