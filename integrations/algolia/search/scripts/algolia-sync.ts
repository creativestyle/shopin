#!/usr/bin/env node
/**
 * Sync products from commercetools to Algolia.
 *
 * Usage: npm run sync -- [options]
 *
 * Reads CT and Algolia credentials from the root .env file.
 * Fetches all published products from CT and pushes them to the Algolia index.
 * Also syncs filterable variant attributes and configures faceting.
 * Each record lists the languages whose store's Product Selections leave it out.
 */
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { Command } from 'commander'
import { algoliasearch } from 'algoliasearch'

import {
  parseStoreKeyPairs,
  resolveStoreKeys,
  shopConfigStoreKeys,
} from '../src/mappers/algolia-assortment'
import { LANGUAGES } from '../src/mappers/algolia-record'
import { runSync } from '../src/sync/run-sync'

// ---- env validation ----
function requireEnv(key: string): string {
  const val = process.env[key]
  if (!val) {
    throw new Error(`Missing env var: ${key}`)
  }
  return val
}

// ---- store assortment ----
// dist/scripts → the repo root
const REPO_ROOT = resolve(__dirname, '../../../../..')

/** The shop config setup wrote (config/shop), read in a child process like the BFF loads it. */
function readShopConfig(): unknown {
  const read = spawnSync(
    process.execPath,
    ['-p', "JSON.stringify(require('@config/shop/config').config)"],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  )
  if (read.status !== 0) {
    throw new Error(
      `The shop config cannot be read for its storeKeys (run npm run setup, or give every language with --store-keys): ${read.stderr.trim()}`
    )
  }
  return JSON.parse(read.stdout) as unknown
}

/** Each language's store key: --store-keys, else the shop config's storeKeys, else COMMERCETOOLS_STORE_KEYS. */
function storeKeysForSync(flag: string | undefined): Record<string, string> {
  const fromFlag = parseStoreKeyPairs(flag, '--store-keys')
  const flagCoversAll = LANGUAGES.every((lang) => fromFlag[lang])
  return resolveStoreKeys(
    {
      flag,
      shopConfig: flagCoversAll ? {} : shopConfigStoreKeys(readShopConfig()),
      env: process.env.COMMERCETOOLS_STORE_KEYS,
    },
    LANGUAGES
  )
}

// ---- CLI ----
const program = new Command()

program
  .name('algolia-sync')
  .description('Sync products from commercetools to Algolia')
  .option('--dry-run', 'Fetch and map products without pushing to Algolia')
  .option(
    '--store-keys <pairs>',
    "Store per language, e.g. en-US:us-store,de-DE:eu-store (default: the shop config's storeKeys, then COMMERCETOOLS_STORE_KEYS)"
  )
  .action(async (opts: { dryRun?: boolean; storeKeys?: string }) => {
    const storeKeys = storeKeysForSync(opts.storeKeys)
    console.log(
      'Store keys:',
      LANGUAGES.map((lang) => `${lang}:${storeKeys[lang]}`).join(', ')
    )

    const commercetools = {
      projectKey: requireEnv('COMMERCETOOLS_PROJECT_KEY'),
      clientId: requireEnv('COMMERCETOOLS_CLIENT_ID'),
      clientSecret: requireEnv('COMMERCETOOLS_CLIENT_SECRET'),
      authUrl: requireEnv('COMMERCETOOLS_AUTH_URL'),
      apiUrl: requireEnv('COMMERCETOOLS_API_URL'),
    }
    const algoliaAppId = requireEnv('ALGOLIA_APP_ID')
    const algoliaWriteApiKey = requireEnv('ALGOLIA_WRITE_API_KEY')
    const algoliaIndexName = requireEnv('ALGOLIA_INDEX_NAME')
    const algolia = algoliasearch(algoliaAppId, algoliaWriteApiKey)

    await runSync(
      {
        commercetools,
        indexName: algoliaIndexName,
        storeKeys,
        dryRun: opts.dryRun,
      },
      { fetch, algolia }
    )
  })

program.parse()
