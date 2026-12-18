import { Logger } from '@nestjs/common'
import { DataSourceModule } from './data-source.module'

// One installed commerce integration with a check, so the module checks it at start
jest.mock('../shop/shop', () => {
  const installed = {
    id: 'acme',
    integration: {
      descriptor: { category: 'commerce' },
      credentialsCheck: 'ACME_CHECK',
    },
  }
  return {
    ...jest.requireActual('../shop/shop'),
    SHOP_INTEGRATIONS: {
      shop: { options: {} },
      byCategory: { commerce: [installed] },
      all: [],
    },
  }
})

const unavailableAtStart = (
  Reflect.getMetadata('providers', DataSourceModule) as {
    provide: unknown
    useFactory?: (...checks: unknown[]) => Promise<Set<unknown>>
  }[]
).find(({ provide }) => provide === 'UNAVAILABLE')!.useFactory!

describe('the credential checks at start', () => {
  afterEach(() => jest.restoreAllMocks())

  it('logs a check that throws with its error, keeping the error text out of the message', async () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {})
    const failure = new Error('Jane Doe, +49 170 1234567: request failed')

    const unavailable = await unavailableAtStart({
      check: async () => {
        throw failure
      },
    })

    expect(unavailable.size).toBe(0)
    expect(warn).toHaveBeenCalledWith(
      { err: failure },
      'Could not check the credentials of commerce "acme" at start'
    )
  })
})
