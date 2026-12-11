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
