import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveStoreKeys } from '@integrations/commercetools-core'
import { CommercetoolsStores } from '../config/stores'

const STORE_KEYS = { 'en-US': 'us-store', 'de-DE': 'eu-store' }

/** The real stores over a fake Store read: each language's store answers `body`. */
export function fakeStoresAnswering(
  body: object,
  storeKeys: Record<string, string> = STORE_KEYS
) {
  const execute = async () => ({ body })
  const client = {
    stores: () => ({ withKey: () => ({ get: () => ({ execute }) }) }),
  }
  return new CommercetoolsStores(
    { storeKeys },
    { get: () => undefined } as never,
    { getClient: () => client } as never
  )
}

/** The real stores over a fake Store read: each language's store has these distribution channels. */
export function fakeStores(...distributionChannels: string[]) {
  return fakeStoresOf(STORE_KEYS, ...distributionChannels)
}

/** As fakeStores, with these store keys per language */
export function fakeStoresOf(
  storeKeys: Record<string, string>,
  ...distributionChannels: string[]
) {
  return fakeStoresAnswering(
    {
      distributionChannels: distributionChannels.map((id) => ({
        typeId: 'channel',
        id,
      })),
    },
    storeKeys
  )
}

/** For a run against a real project: its own store keys (the shop config's, else COMMERCETOOLS_STORE_KEYS), without a channel */
export async function projectStores() {
  const file = join(__dirname, '../../../../../config/shop/shopin.config.ts')
  const { default: shop } = await import(pathToFileURL(file).href)
  const commerce = [shop.commerce]
    .flat()
    .find((choice) => choice?.use === 'commercetools')
  return fakeStoresOf(
    resolveStoreKeys(
      commerce?.options?.storeKeys,
      process.env.COMMERCETOOLS_STORE_KEYS
    )
  )
}
