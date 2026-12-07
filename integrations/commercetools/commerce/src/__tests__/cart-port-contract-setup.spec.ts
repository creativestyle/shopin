import type { ProductProjection, Type } from '@commercetools/platform-sdk'
import {
  missingContractPrerequisites,
  pickContractProduct,
} from './cart-port-contract-setup'

const product = (
  id: string,
  ...prices: { currencyCode: string; country?: string; customerGroup?: true }[]
) =>
  ({
    id,
    masterVariant: {
      prices: prices.map(({ currencyCode, country, customerGroup }) => ({
        value: { currencyCode },
        country,
        customerGroup: customerGroup && { typeId: 'customer-group', id: 'g' },
      })),
    },
  }) as unknown as ProductProjection

const cartType = (fieldType: string) =>
  ({
    fieldDefinitions: [{ name: 'giftMessage', type: { name: fieldType } }],
  }) as unknown as Type

describe('cart port contract setup', () => {
  describe('pickContractProduct', () => {
    it('picks the first product a cart in the currency and country can price', () => {
      const picked = pickContractProduct(
        [
          product('unpriced'),
          product('other-currency', { currencyCode: 'USD' }),
          product('other-country', { currencyCode: 'EUR', country: 'AT' }),
          product('group-only', { currencyCode: 'EUR', customerGroup: true }),
          product('priced', { currencyCode: 'EUR', country: 'DE' }),
          product('also-priced', { currencyCode: 'EUR' }),
        ],
        'EUR',
        'DE'
      )

      expect(picked).toBe('priced')
    })

    it('finds none when no product has such a price', () => {
      expect(
        pickContractProduct(
          [product('p', { currencyCode: 'USD' })],
          'EUR',
          'DE'
        )
      ).toBeUndefined()
    })
  })

  describe('missingContractPrerequisites', () => {
    it('names every missing part at once', () => {
      expect(
        missingContractPrerequisites(
          {
            productId: undefined,
            cartType: cartType('Number'),
            discountCodes: false,
          },
          'EUR'
        )
      ).toEqual([
        'a published product whose master variant has a price in EUR for every customer',
        'the "shopin-cart" Type with a giftMessage field of type String, and view_types on the API client',
        "manage_cart_discounts and manage_discount_codes on the API client of the run (a client of its own, never the BFF's), to create the two test discount codes",
      ])
    })

    it('names nothing when the project has it all', () => {
      expect(
        missingContractPrerequisites(
          { productId: 'p', cartType: cartType('String'), discountCodes: true },
          'EUR'
        )
      ).toEqual([])
    })

    it('names the Type when the project has none', () => {
      expect(
        missingContractPrerequisites(
          { productId: 'p', cartType: undefined, discountCodes: true },
          'EUR'
        )
      ).toEqual([
        'the "shopin-cart" Type with a giftMessage field of type String, and view_types on the API client',
      ])
    })
  })
})
