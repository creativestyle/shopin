import { Inject, Injectable } from '@nestjs/common'
import { optionsToken, type IntegrationOptions } from '@core/integration-kit'
import type { Client } from '@integrations/commercetools-core'
import { COMMERCETOOLS_CLIENT } from '../client/client.module'
import { PORT } from '../descriptor'
import { SalesCounter } from '../sales/sales-counter'

const MAX_DAYS = 365

/** The shop config's `bestSellingDays`: undefined when it names none; anything but 1 to 365 days stops the BFF at start. */
export function resolveBestSellingDays(value: unknown): number | undefined {
  if (value === undefined) {
    return undefined
  }
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_DAYS
  ) {
    throw new Error(
      `bestSellingDays in the shop config's commerce options must be a whole number of days from 1 to ${MAX_DAYS}, not ${JSON.stringify(value)}.`
    )
  }
  return value
}

/** The `bestSellingDays` a shop config, as setup built it, gives commercetools commerce (for the reconciliation script) */
export function bestSellingDaysOf(config: unknown): number | undefined {
  const commerce = (config as { commerce?: unknown } | undefined)?.commerce
  const choice = [commerce]
    .flat()
    .find(
      (c): c is { use: string; options?: IntegrationOptions } =>
        typeof c === 'object' &&
        c !== null &&
        (c as { use?: unknown }).use === 'commercetools'
    )
  return resolveBestSellingDays(choice?.options?.bestSellingDays)
}

/** The sales counter behind the best-selling sort; none while the shop config names no `bestSellingDays`. */
@Injectable()
export class BestSelling {
  readonly counter: SalesCounter | undefined

  constructor(
    @Inject(COMMERCETOOLS_CLIENT) client: Client,
    @Inject(optionsToken(PORT)) options: IntegrationOptions
  ) {
    const days = resolveBestSellingDays(options.bestSellingDays)
    this.counter =
      days === undefined ? undefined : new SalesCounter(client, days)
  }
}
