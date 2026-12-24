#!/usr/bin/env node
/**
 * Counts the units each product sold in the last 30 days, for the best-selling sort. Run it nightly:
 * npm run sales:count -w @integrations/commercetools-commerce (see the README, "Best-selling sort").
 */
import type { ConfigService } from '@nestjs/config'
import {
  ServerClientService,
  lackingScopes,
  requestClientToken,
} from '@integrations/commercetools-core'
import { countUnits } from '../src/sales/count-units'

const SCOPES = [
  'view_products',
  'manage_products',
  'manage_product_types',
  'view_orders',
  'view_customer_groups',
]

/** Its own API client: the shop's cannot write products */
const OWN_CLIENT: Record<string, string> = {
  COMMERCETOOLS_CLIENT_ID: 'COMMERCETOOLS_SALES_CLIENT_ID',
  COMMERCETOOLS_CLIENT_SECRET: 'COMMERCETOOLS_SALES_CLIENT_SECRET',
}
const config = {
  getOrThrow: (key: string) => {
    const name = OWN_CLIENT[key] ?? key
    const value = process.env[name]
    if (!value) {
      throw new Error(`${name} is not set`)
    }
    return value
  },
} as ConfigService

async function main() {
  const projectKey = config.getOrThrow<string>('COMMERCETOOLS_PROJECT_KEY')
  const client = new ServerClientService(config).getClient()
  const token = await requestClientToken(config)
  if (token === 'rejected') {
    throw new Error('commercetools rejected COMMERCETOOLS_SALES_CLIENT_ID')
  }
  const missing = token ? lackingScopes(token.scope, projectKey, SCOPES) : []
  if (missing.length) {
    throw new Error(`The sales API client lacks ${missing.join(', ')}`)
  }
  await countUnits(client, console.log)
}

main().catch((error: unknown) => {
  // The message alone, which the client wraps when no answer came: its error carries the whole request
  const { message, error: cause } = error as {
    message?: string
    error?: { message?: string }
  }
  console.error(`Sales count failed: ${message ?? cause?.message}`)
  process.exitCode = 1
})
