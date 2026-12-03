import {
  CartService,
  cartFields,
  mapCartToResponse,
  type CartApiResponse,
} from '..'

function apiCart(custom?: CartApiResponse['custom']): CartApiResponse {
  return {
    id: 'cart-1',
    version: 3,
    totalPrice: { centAmount: 0, currencyCode: 'EUR' },
    custom,
  } as CartApiResponse
}

const typed = (fields: Record<string, unknown>, id = 'shopin-cart-id') => ({
  type: { typeId: 'type' as const, id },
  fields,
})

describe('commercetools cart fields', () => {
  const declared = { ...cartFields }

  beforeEach(() => {
    Object.assign(cartFields, { writable: ['giftMessage'] })
  })
  afterEach(() => {
    Object.assign(cartFields, declared)
  })

  describe('mapper', () => {
    it('reads the writable custom fields onto the cart', () => {
      const cart = mapCartToResponse(
        apiCart(typed({ giftMessage: 'Hello', internalFlag: true })),
        'en-US'
      )

      expect(cart.fields).toEqual({ giftMessage: 'Hello' })
    })

    it('leaves out a field whose value is not a string, number or boolean', () => {
      const cart = mapCartToResponse(
        apiCart(typed({ giftMessage: { en: 'Hello' } })),
        'en-US'
      )

      expect(cart.fields).toBeUndefined()
    })

    it('leaves out a field the read hook adds outside the contract, keeping the others', () => {
      Object.assign(cartFields, {
        read: () => ({ giftMessage: 'Hello', gift_note: 'x' }),
      })

      expect(mapCartToResponse(apiCart(), 'en-US').fields).toEqual({
        giftMessage: 'Hello',
      })
    })
  })

  describe('setCartFields', () => {
    function createService(current: CartApiResponse) {
      const post = jest
        .fn()
        .mockReturnValue({ execute: async () => ({ body: current }) })
      const client = {
        me: () => ({
          carts: () => ({
            withId: () => ({
              get: () => ({ execute: async () => ({ body: current }) }),
              post,
            }),
          }),
        }),
      }
      const withKey = jest.fn().mockReturnValue({
        get: () => ({
          execute: async () => ({ body: { id: 'shopin-cart-id' } }),
        }),
      })
      const server = { getClient: () => ({ types: () => ({ withKey }) }) }
      const service = new CartService(
        { getClient: jest.fn().mockResolvedValue(client) } as never,
        server as never,
        { getCurrentLanguage: () => 'en-US' } as never
      )
      const sent = () => post.mock.calls[0][0].body
      return { service, sent, post, withKey }
    }

    it('declares the writable fields to the BFF', () => {
      const { service } = createService(apiCart())

      expect(service.writableCartFields).toEqual(['giftMessage'])
    })

    it('sets the cart Type with the fields on a cart that has none', async () => {
      const { service, sent } = createService(apiCart())

      await service.setCartFields('cart-1', { giftMessage: 'Hello' })

      expect(sent()).toEqual({
        version: 3,
        actions: [
          {
            action: 'setCustomType',
            type: { typeId: 'type', key: 'shopin-cart' },
            fields: { giftMessage: 'Hello' },
          },
        ],
      })
    })

    it('sets each field on a cart that has a Type, and removes one set to null', async () => {
      const { service, sent } = createService(apiCart(typed({})))

      await service.setCartFields('cart-1', {
        giftMessage: 'Hello',
        other: null,
      })

      expect(sent().actions).toEqual([
        { action: 'setCustomField', name: 'giftMessage', value: 'Hello' },
        { action: 'setCustomField', name: 'other' },
      ])
    })

    it('refuses a cart that carries another Type, naming both, and sends nothing', async () => {
      const { service, post, withKey } = createService(
        apiCart(typed({}, 'extension-id'))
      )

      await expect(
        service.setCartFields('cart-1', { giftMessage: 'Hello' })
      ).rejects.toThrow(/extension-id.*"shopin-cart"/)
      expect(withKey).toHaveBeenCalledWith({ key: 'shopin-cart' })
      expect(post).not.toHaveBeenCalled()
    })
  })
})
