import { optionsToken, type Category } from '@core/integration-kit'
import {
  optionProviders,
  resolveIntegrations,
  type InstalledIntegration,
} from './shop'

const installed = (
  id: string,
  category: Category,
  options: Record<string, { description: string }> = {}
): InstalledIntegration => ({
  id,
  integration: {
    descriptor: { category, name: id, description: id, env: [], options },
    module: class {},
    port: `${id}-${category}`,
  },
})

describe('optionProviders', () => {
  it("provides each integration the options the shop config gives it, under its port's options token", () => {
    const storeKeys = { 'en-US': 'us-store', 'de-DE': 'eu-store' }
    const shop = resolveIntegrations(
      {
        demo: true,
        commerce: [{ use: 'commercetools', options: { storeKeys } }, 'mock'],
      },
      [
        installed('commercetools', 'commerce', {
          storeKeys: { description: '' },
        }),
        installed('mock', 'commerce'),
      ]
    )

    expect(optionProviders(shop)).toEqual([
      {
        provide: optionsToken('commercetools-commerce'),
        useValue: { storeKeys },
      },
      { provide: optionsToken('mock-commerce'), useValue: {} },
    ])
  })
})
