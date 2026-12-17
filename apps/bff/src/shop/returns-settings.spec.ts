import type { ReturnsSettings } from '@core/contracts/order/return'
import { returnsSettingsProvider } from './returns-settings'

let returns: ReturnsSettings | undefined

jest.mock('./shop', () => ({
  SHOP_INTEGRATIONS: {
    get shop() {
      return { returns }
    },
  },
}))

const settings: ReturnsSettings = {
  enabled: true,
  windowDays: 14,
  cost: { EUR: 0 },
}

describe('returnsSettingsProvider', () => {
  it("gives the shop config's returns while they are on", () => {
    returns = settings

    expect(returnsSettingsProvider.useFactory()).toBe(settings)
  })

  it.each([
    ['switched off', { ...settings, enabled: false }],
    ['left out', undefined],
  ])('gives none while returns are %s', (_, value) => {
    returns = value

    expect(returnsSettingsProvider.useFactory()).toBeUndefined()
  })
})
