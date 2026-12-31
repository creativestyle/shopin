import assert from 'node:assert/strict'
import { after, afterEach, beforeEach, describe, it, mock } from 'node:test'
import { Logger } from '@nestjs/common'
import { CartFieldsError } from '@core/contracts/cart/cart'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { CART_WRITABLE_FIELDS } from '@integrations/commercetools-core'
import {
  CartService,
  cartFields,
  mapCartToResponse,
  type CartApiResponse,
} from '..'
import { fakeStores } from './fake-stores'
import { DISCOUNT_EXPAND } from '../schemas/cart'

function apiCart(custom?: CartApiResponse['custom']): CartApiResponse {
  return {
    id: 'cart-1',
    version: 3,
    totalPrice: { centAmount: 0, currencyCode: 'EUR', fractionDigits: 2 },
    custom,
  } as CartApiResponse
}

const typed = (fields: Record<string, unknown>, id = 'shopin-cart-id') => ({
  type: { typeId: 'type' as const, id },
  fields,
})

describe('commercetools cart fields', () => {
  const { read } = cartFields
  const writable = CART_WRITABLE_FIELDS as string[]
  // A field a developer declared: the hooks must give the list back, not empty it
  writable.push('deliveryNote')
  const atLoad = [...writable]
  after(() => assert.deepEqual(writable, atLoad))
  let warn: ReturnType<typeof mock.method>
  let staticWarn: ReturnType<typeof mock.method>
  let declared: string[] = []

  beforeEach(() => {
    declared = writable.splice(0, writable.length, 'giftMessage')
    warn = mock.method(Logger.prototype, 'warn', () => {})
    staticWarn = mock.method(Logger, 'warn', () => {})
  })
  afterEach(() => {
    writable.splice(0, writable.length, ...declared)
    Object.assign(cartFields, { read })
    mock.restoreAll()
  })

  it('declares exactly CART_WRITABLE_FIELDS, the list the client scopes are asked for, even when reassigned', () => {
    assert.throws(
      () => Object.assign(cartFields, { writable: ['other'] }),
      TypeError
    )
    assert.equal(cartFields.writable, CART_WRITABLE_FIELDS)
  })

  describe('mapper', () => {
    it('reads the writable custom fields onto the cart', () => {
      const cart = mapCartToResponse(
        apiCart(typed({ giftMessage: 'Hello', internalFlag: true })),
        'en-US'
      )

      assert.deepEqual(cart.fields, { giftMessage: 'Hello' })
    })

    it('leaves out a field whose value is not a string, number or boolean', () => {
      const cart = mapCartToResponse(
        apiCart(typed({ giftMessage: { en: 'Hello' } })),
        'en-US'
      )

      assert.equal(cart.fields, undefined)
    })

    it('leaves out a field the read hook adds outside the contract, keeping the others', () => {
      Object.assign(cartFields, {
        read: () => ({ giftMessage: 'Hello', gift_note: 'x' }),
      })

      assert.deepEqual(mapCartToResponse(apiCart(), 'en-US').fields, {
        giftMessage: 'Hello',
      })
    })

    it('maps the cart without fields when the read hook throws, warning about the hook', () => {
      const degraded = mock.fn()
      Object.assign(globalThis, {
        [Symbol.for('shopin.markDegraded')]: degraded,
      })
      Object.assign(cartFields, {
        read: () => {
          throw new Error('hook bug')
        },
      })

      const cart = mapCartToResponse(apiCart(), 'en-US')

      assert.equal(cart.id, 'cart-1')
      assert.equal(cart.fields, undefined)
      assert.ok(
        calledWith(
          warn,
          (message: unknown) =>
            typeof message === 'string' && message.includes('cartFields.read')
        )
      )
      assert.equal(degraded.mock.callCount(), 1)
    })
  })

  describe('setCartFields', () => {
    function createService(current: CartApiResponse, postError?: unknown) {
      const post = mock.fn(() => ({
        execute: async () => {
          if (postError) {
            throw postError
          }
          return { body: current }
        },
      }))
      const get = mock.fn(() => ({
        execute: async () => ({ body: current }),
      }))
      const client = {
        inStoreKeyWithStoreKeyValue: (): unknown => client,
        me: () => ({
          carts: () => ({
            withId: () => ({
              get,
              post,
            }),
          }),
        }),
      }
      const withKey = mock.fn(() => ({
        get: () => ({
          execute: async () => ({ body: { id: 'shopin-cart-id' } }),
        }),
      }))
      const server = { getClient: () => ({ types: () => ({ withKey }) }) }
      const service = new CartService(
        { getClient: async () => client } as never,
        server as never,
        { getCurrentLanguage: () => 'en-US' } as never,
        fakeStores()
      )
      const sent = () =>
        (post.mock.calls[0]!.arguments as unknown[] as [{ body: unknown }])[0]
          .body as { actions: unknown[] }
      return { service, sent, post, get, withKey }
    }

    it('declares the writable fields to the BFF', () => {
      const { service } = createService(apiCart())

      assert.deepEqual(service.writableCartFields, ['giftMessage'])
    })

    it('sets the cart Type with the fields on a cart that has none', async () => {
      const { service, sent } = createService(apiCart())

      await service.setCartFields('cart-1', { giftMessage: 'Hello' })

      assert.deepEqual(sent(), {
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

      assert.deepEqual(sent().actions, [
        { action: 'setCustomField', name: 'giftMessage', value: 'Hello' },
        { action: 'setCustomField', name: 'other' },
      ])
    })

    it('refuses a cart that carries another Type as otherType, and sends nothing', async () => {
      const { service, post, withKey } = createService(
        apiCart(typed({}, 'extension-id'))
      )

      await assert.rejects(
        service.setCartFields('cart-1', { giftMessage: 'Hello' }),
        new CartFieldsError('otherType')
      )
      assert.ok(calledWith(withKey, { key: 'shopin-cart' }))
      assert.equal(post.mock.callCount(), 0)
      // The operator learns which Type blocks the save
      assert.ok(
        calledWith(
          staticWarn,
          (message: unknown) =>
            typeof message === 'string' &&
            /extension-id.*"shopin-cart"/.test(message),
          'CartService'
        )
      )
    })

    it('sets the values and leaves out the nulls on a cart without a Type', async () => {
      const { service, sent } = createService(apiCart())

      await service.setCartFields('cart-1', {
        giftMessage: 'Hello',
        other: null,
      })

      assert.deepEqual(sent().actions, [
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

      assert.equal(post.mock.callCount(), 0)
      assert.equal(cart.id, 'cart-1')
      // The cart answered is read whole, discount codes and payments included, as after a save
      const [request, ...rest] = (get.mock.calls.at(-1)?.arguments ??
        []) as unknown[] as [{ queryArgs: { expand: string[] } }?]
      assert.deepEqual(rest, [])
      assert.deepEqual(Object.keys(request ?? {}), ['queryArgs'])
      assert.deepEqual(Object.keys(request!.queryArgs), ['expand'])
      for (const expand of [
        'discountCodes[*].discountCode',
        'paymentInfo.payments[*]',
        ...DISCOUNT_EXPAND,
      ]) {
        assert.ok(request!.queryArgs.expand.includes(expand), expand)
      }
    })

    it('refuses a value of the wrong type for the field as invalidValue', async () => {
      const { service } = createService(apiCart(typed({})), {
        statusCode: 400,
        body: { errors: [{ code: 'InvalidField' }] },
      })

      await assert.rejects(
        service.setCartFields('cart-1', { giftMessage: 42 }),
        new CartFieldsError('invalidValue')
      )
    })

    it('rethrows a 400 with another code unchanged', async () => {
      const rejection = {
        statusCode: 400,
        body: { errors: [{ code: 'InvalidOperation' }] },
      }
      const { service } = createService(apiCart(typed({})), rejection)

      await assert.rejects(
        service.setCartFields('cart-1', { giftMessage: 'Hello' }),
        (error) => error === rejection
      )
    })
  })
})
