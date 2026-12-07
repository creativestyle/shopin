import { Logger } from '@nestjs/common'
import { CartFieldsError } from '@core/contracts/cart/cart'
import {
  CartService,
  cartFields,
  mapCartToResponse,
  type CartApiResponse,
} from '..'
import { fakeStores } from './fake-stores'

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
  let warn: jest.SpiedFunction<typeof Logger.prototype.warn>
  let staticWarn: jest.SpiedFunction<typeof Logger.warn>

  beforeEach(() => {
    Object.assign(cartFields, { writable: ['giftMessage'] })
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
    staticWarn = jest.spyOn(Logger, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    Object.assign(cartFields, declared)
    jest.restoreAllMocks()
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

    it('maps the cart without fields when the read hook throws, warning about the hook', () => {
      Object.assign(cartFields, {
        read: () => {
          throw new Error('hook bug')
        },
      })

      const cart = mapCartToResponse(apiCart(), 'en-US')

      expect(cart.id).toBe('cart-1')
      expect(cart.fields).toBeUndefined()
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('cartFields.read')
      )
    })
  })

  describe('setCartFields', () => {
    function createService(current: CartApiResponse, postError?: unknown) {
      const post = jest.fn().mockReturnValue({
        execute: async () => {
          if (postError) {
            throw postError
          }
          return { body: current }
        },
      })
      const get = jest
        .fn()
        .mockReturnValue({ execute: async () => ({ body: current }) })
      const client = {
        me: () => ({
          carts: () => ({
            withId: () => ({
              get,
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
        { getCurrentLanguage: () => 'en-US' } as never,
        fakeStores()
      )
      const sent = () => post.mock.calls[0][0].body
      return { service, sent, post, get, withKey }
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

    it('refuses a cart that carries another Type as otherType, and sends nothing', async () => {
      const { service, post, withKey } = createService(
        apiCart(typed({}, 'extension-id'))
      )

      await expect(
        service.setCartFields('cart-1', { giftMessage: 'Hello' })
      ).rejects.toEqual(new CartFieldsError('otherType'))
      expect(withKey).toHaveBeenCalledWith({ key: 'shopin-cart' })
      expect(post).not.toHaveBeenCalled()
      // The operator learns which Type blocks the save
      expect(staticWarn).toHaveBeenCalledWith(
        expect.stringMatching(/extension-id.*"shopin-cart"/),
        'CartService'
      )
    })

    it('sets the values and leaves out the nulls on a cart without a Type', async () => {
      const { service, sent } = createService(apiCart())

      await service.setCartFields('cart-1', {
        giftMessage: 'Hello',
        other: null,
      })

      expect(sent().actions).toEqual([
        {
          action: 'setCustomType',
          type: { typeId: 'type', key: 'shopin-cart' },
          fields: { giftMessage: 'Hello' },
        },
      ])
    })

    it('removing fields from a cart without a Type sends nothing and returns the cart', async () => {
      const { service, post, get } = createService(apiCart())

      const cart = await service.setCartFields('cart-1', { giftMessage: null })

      expect(post).not.toHaveBeenCalled()
      expect(cart.id).toBe('cart-1')
      // The cart answered is read whole, discount codes and payments included, as after a save
      expect(get).toHaveBeenLastCalledWith({
        queryArgs: {
          expand: expect.arrayContaining([
            'discountCodes[*].discountCode',
            'paymentInfo.payments[*]',
          ]),
        },
      })
    })

    it('refuses a value of the wrong type for the field as invalidValue', async () => {
      const { service } = createService(apiCart(typed({})), {
        statusCode: 400,
        body: { errors: [{ code: 'InvalidField' }] },
      })

      await expect(
        service.setCartFields('cart-1', { giftMessage: 42 })
      ).rejects.toEqual(new CartFieldsError('invalidValue'))
    })

    it('rethrows a 400 with another code unchanged', async () => {
      const rejection = {
        statusCode: 400,
        body: { errors: [{ code: 'InvalidOperation' }] },
      }
      const { service } = createService(apiCart(typed({})), rejection)

      await expect(
        service.setCartFields('cart-1', { giftMessage: 'Hello' })
      ).rejects.toBe(rejection)
    })
  })
})
