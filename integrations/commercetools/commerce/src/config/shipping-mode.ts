import { Inject, Injectable } from '@nestjs/common'
import { optionsToken, type IntegrationOptions } from '@core/integration-kit'
import { PORT } from '../descriptor'

export type ShippingMode = 'Single' | 'Multiple'

/** The shop config's `shippingMode`, `Multiple` when it names none; any other value stops the BFF at start. */
export function resolveShippingMode(value: unknown): ShippingMode {
  if (value === undefined || value === 'Multiple') {
    return 'Multiple'
  }
  if (value === 'Single') {
    return 'Single'
  }
  throw new Error(
    `shippingMode in the shop config's commerce options must be 'Multiple' or 'Single', not ${JSON.stringify(value)}.`
  )
}

/** The shipping mode new carts are created in. */
@Injectable()
export class CartShippingMode {
  readonly mode: ShippingMode

  constructor(@Inject(optionsToken(PORT)) options: IntegrationOptions) {
    this.mode = resolveShippingMode(options.shippingMode)
  }
}
