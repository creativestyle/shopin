import { CommercetoolsStores } from '../config/stores'

/** The real stores over a fake Store read: each language's store has these distribution channels. */
export function fakeStores(...distributionChannels: string[]) {
  return fakeStoresOf(
    { 'en-US': 'us-store', 'de-DE': 'eu-store' },
    ...distributionChannels
  )
}

/** As fakeStores, with these store keys per language */
export function fakeStoresOf(
  storeKeys: Record<string, string>,
  ...distributionChannels: string[]
) {
  const execute = async () => ({
    body: {
      distributionChannels: distributionChannels.map((id) => ({
        typeId: 'channel',
        id,
      })),
    },
  })
  const client = {
    stores: () => ({ withKey: () => ({ get: () => ({ execute }) }) }),
  }
  return new CommercetoolsStores(
    { storeKeys },
    { get: () => undefined } as never,
    { getClient: () => client } as never
  )
}
