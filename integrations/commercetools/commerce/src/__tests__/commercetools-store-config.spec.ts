import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { StoreConfigService } from '../services/store-config.service'

function createService(
  store: { countries?: { code: string }[] } | undefined,
  project: Promise<{ body: { countries?: string[] } }>
) {
  const getStore = mock.fn<(language: string) => Promise<typeof store>>(
    async () => store
  )
  const service = new StoreConfigService(
    { getClient: () => ({ get: () => ({ execute: () => project }) }) } as never,
    { storeKey: () => 'eu-store', getStore } as never,
    { getCurrentLanguage: () => 'de-DE' } as never
  )
  return { service, getStore }
}

describe('store config', () => {
  afterEach(() => mock.restoreAll())

  it("takes the shipping countries from the language's store and the billing ones from the project", async () => {
    const { service, getStore } = createService(
      { countries: [{ code: 'DE' }, { code: 'AT' }] },
      Promise.resolve({ body: { countries: ['DE', 'AT', 'US'] } })
    )

    assert.deepEqual(await service.getStoreConfig(), {
      shippingCountries: ['DE', 'AT'],
      projectCountries: ['DE', 'AT', 'US'],
    })
    assert.ok(calledWith(getStore, 'de-DE'))
  })

  it('warns where to configure countries when the store has none', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    const { service } = createService(
      { countries: [] },
      Promise.resolve({ body: { countries: ['DE'] } })
    )

    await service.getStoreConfig()

    assert.ok(
      calledWith(
        warn,
        'commercetools Store "eu-store" has no countries configured. Configure shipping destinations in Merchant Center → Stores → eu-store → Countries.'
      )
    )
  })

  it('reads as no countries when the store or the project cannot be read', async () => {
    // What the kit's markDegraded calls while metrics are on
    const degraded = mock.fn()
    Object.assign(globalThis, { [Symbol.for('shopin.markDegraded')]: degraded })
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    const { service } = createService(
      undefined,
      Promise.reject(new Error('down'))
    )

    assert.deepEqual(await service.getStoreConfig(), {
      shippingCountries: [],
      projectCountries: [],
    })
    assert.ok(
      calledWith(
        warn,
        (context: unknown) => context !== undefined && context !== null,
        'Failed to fetch commercetools project countries; returning empty list.'
      )
    )
    assert.equal(degraded.mock.callCount(), 1)
    // A store that cannot be read is logged where it is read, not as one without countries
    assert.equal(warn.mock.callCount(), 1)
  })
})
