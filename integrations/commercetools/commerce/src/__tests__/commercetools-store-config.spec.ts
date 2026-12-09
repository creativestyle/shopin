import { Logger } from '@nestjs/common'
import { StoreConfigService } from '../services/store-config.service'

function createService(
  store: { countries?: { code: string }[] } | undefined,
  project: Promise<{ body: { countries?: string[] } }>
) {
  const getStore = jest.fn().mockResolvedValue(store)
  const service = new StoreConfigService(
    { getClient: () => ({ get: () => ({ execute: () => project }) }) } as never,
    { storeKey: () => 'eu-store', getStore } as never,
    { getCurrentLanguage: () => 'de-DE' } as never
  )
  return { service, getStore }
}

describe('store config', () => {
  afterEach(() => jest.restoreAllMocks())

  it("takes the shipping countries from the language's store and the billing ones from the project", async () => {
    const { service, getStore } = createService(
      { countries: [{ code: 'DE' }, { code: 'AT' }] },
      Promise.resolve({ body: { countries: ['DE', 'AT', 'US'] } })
    )

    await expect(service.getStoreConfig()).resolves.toEqual({
      shippingCountries: ['DE', 'AT'],
      projectCountries: ['DE', 'AT', 'US'],
    })
    expect(getStore).toHaveBeenCalledWith('de-DE')
  })

  it('warns where to configure countries when the store has none', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const { service } = createService(
      { countries: [] },
      Promise.resolve({ body: { countries: ['DE'] } })
    )

    await service.getStoreConfig()

    expect(warn).toHaveBeenCalledWith(
      'commercetools Store "eu-store" has no countries configured. Configure shipping destinations in Merchant Center → Stores → eu-store → Countries.'
    )
  })

  it('reads as no countries when the store or the project cannot be read', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const { service } = createService(
      undefined,
      Promise.reject(new Error('down'))
    )

    await expect(service.getStoreConfig()).resolves.toEqual({
      shippingCountries: [],
      projectCountries: [],
    })
    expect(warn).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to fetch commercetools project countries; returning empty list.'
    )
    // A store that cannot be read is logged where it is read, not as one without countries
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
