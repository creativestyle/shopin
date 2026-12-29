import { Inject, Injectable } from '@nestjs/common'
import { optionsToken, type IntegrationOptions } from '@core/integration-kit'
import { PORT } from '../descriptor'

export type InventoryMode = 'ReserveOnOrder' | 'TrackOnly' | 'None'

const MODES: readonly InventoryMode[] = ['ReserveOnOrder', 'TrackOnly', 'None']

/** The shop config's `inventoryMode`, `ReserveOnOrder` when it names none; any other value stops the BFF at start. */
export function resolveInventoryMode(value: unknown): InventoryMode {
  if (value === undefined) {
    return 'ReserveOnOrder'
  }
  const mode = MODES.find((known) => known === value)
  if (!mode) {
    throw new Error(
      `inventoryMode in the shop config's commerce options must be 'ReserveOnOrder', 'TrackOnly' or 'None', not ${JSON.stringify(value)}.`
    )
  }
  return mode
}

/** The inventory mode new carts are created in. */
@Injectable()
export class CartInventoryMode {
  readonly mode: InventoryMode

  constructor(@Inject(optionsToken(PORT)) options: IntegrationOptions) {
    this.mode = resolveInventoryMode(options.inventoryMode)
  }
}
