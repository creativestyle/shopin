import { CommercetoolsStores } from '../config/stores'

/** The real stores over a fake Store read: each language's store has these distribution channels. */
export function fakeStores(...distributionChannels: string[]) {
  const execute = jest.fn().mockResolvedValue({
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
    { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } },
    { get: () => undefined } as never,
    { getClient: () => client } as never
  )
}
