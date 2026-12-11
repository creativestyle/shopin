import type { ReturnErrorCode } from '@core/contracts/order/return'

/** The BFF refused the return (400 with one of the return codes): the form explains it instead of a toast. */
export class ReturnRefusedError extends Error {
  constructor(public readonly code: ReturnErrorCode) {
    super('400 Bad Request')
    this.name = 'ReturnRefusedError'
  }
}
