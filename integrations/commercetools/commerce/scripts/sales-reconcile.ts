#!/usr/bin/env node
/**
 * Reconciles the best-selling sort's sales counts against the commercetools orders; run it on a schedule (README:
 * Best-selling sort). Reads the COMMERCETOOLS_* variables (the root .env, else the environment) and the shop config's
 * bestSellingDays.
 *
 * Usage: npm run sales:reconcile -w @integrations/commercetools-commerce
 */
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { ConfigService } from '@nestjs/config'
import { ServerClientService } from '@integrations/commercetools-core'
import { bestSellingDaysOf } from '../src/config/best-selling'
import { SalesCounter } from '../src/sales/sales-counter'

const REPO_ROOT = resolve(__dirname, '../../../../..')

/** The shop config as setup built it: an integration imports no shop config, so a child process reads it */
function readShopConfig(): unknown {
  const read = spawnSync(
    process.execPath,
    ['-p', "JSON.stringify(require('@config/shop/config').config)"],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  )
  if (read.status !== 0) {
    throw new Error(
      `The shop config cannot be read (run npm run setup): ${read.stderr.trim()}`
    )
  }
  return JSON.parse(read.stdout) as unknown
}

async function main() {
  const days = bestSellingDaysOf(readShopConfig())
  if (days === undefined) {
    throw new Error(
      "The shop config's commercetools options name no bestSellingDays: the best-selling sort is off, so there is nothing to reconcile."
    )
  }
  const client = new ServerClientService(new ConfigService()).getClient()
  const reconciled = await new SalesCounter(client, days).reconcile()
  console.log(
    reconciled
      ? `Units sold in the last ${days} days reconciled: ${reconciled.orders} orders, ${reconciled.products} products.`
      : 'Another reconciliation wrote later totals: nothing changed.'
  )
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
