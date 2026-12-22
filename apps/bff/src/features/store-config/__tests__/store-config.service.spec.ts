import type { ReturnsSettings } from '@core/contracts/order/return'
import { StoreConfigService } from '../store-config.service'

const settings: ReturnsSettings = {
  enabled: true,
  windowDays: 14,
  cost: { USD: 0, EUR: 495 },
}

const createService = (
  returnsSettings: ReturnsSettings | undefined,
  language = 'de-DE'
) =>
  new StoreConfigService(
    {
      getServices: () => ({
        storeConfigService: {
          getStoreConfig: async () => ({
            shippingCountries: ['DE'],
            projectCountries: ['DE'],
          }),
        },
      }),
    } as never,
    { getCurrentLanguage: () => language } as never,
    returnsSettings
  )

describe('StoreConfigService', () => {
  it("promises the window and the cost in the request language's currency", async () => {
    const config = await createService(settings).getStoreConfig()

    expect(config).toEqual(
      expect.objectContaining({
        shippingCountries: ['DE'],
        returns: {
          windowDays: 14,
          cost: {
            regularPriceInCents: 495,
            currency: 'EUR',
            fractionDigits: 2,
          },
        },
      })
    )
  })

  it('promises no returns while they are off', async () => {
    expect((await createService(undefined).getStoreConfig()).returns).toBe(null)
  })
})
