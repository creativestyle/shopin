import { SIGNED_OUT_CODE } from '@core/contracts/auth/signed-out'
import { parseErrorCode } from './error-response'

/** Thrown when the BFF ended the shopper's sign-in (a 401 with SIGNED_OUT); the message starts with the status. */
export class SignedOutError extends Error {
  constructor(message = '401 Unauthorized') {
    super(message)
    this.name = 'SignedOutError'
    Object.setPrototypeOf(this, SignedOutError.prototype)
  }
}

/** Whether the BFF answered that it ended the sign-in; the body stays readable. */
export async function isSignedOutResponse(response: Response) {
  return (
    response.status === 401 &&
    (await parseErrorCode(response.clone())) === SIGNED_OUT_CODE
  )
}

const listeners = new Set<() => void>()

/** Listens for the BFF ending the sign-in (only in the browser); returns the unsubscribe. */
export function onSignedOut(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function notifySignedOut(): void {
  for (const listener of listeners) {
    listener()
  }
}
