import { CommercetoolsStores } from '../config/stores'

/** The real stores over a fake Store read: each language's store answers `body`. */
export function fakeStoresOf(body: object) {
  const execute = jest.fn().mockResolvedValue({ body })
  const client = {
    stores: () => ({ withKey: () => ({ get: () => ({ execute }) }) }),
  }
  return new CommercetoolsStores(
    { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } },
    { get: () => undefined } as never,
    { getClient: () => client } as never
  )
}

/** The real stores over a fake Store read: each language's store has these distribution channels. */
export function fakeStores(...distributionChannels: string[]) {
  return fakeStoresOf({
    distributionChannels: distributionChannels.map((id) => ({
      typeId: 'channel',
      id,
    })),
  })
}
