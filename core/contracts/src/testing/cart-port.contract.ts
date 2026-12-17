import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { CartService } from '../core/data-source-interfaces'

export interface CartPortContractSetup {
  /** The integration's cart port, as the BFF gets it. */
  service: () => CartService | Promise<CartService>
  /**
   * A new cart that discount codes can match (e.g. holding an item); returns its id. Its subtotal must be lower than
   * the two valid codes together, or the cap case proves nothing.
   */
  newCart: (service: CartService) => Promise<string>
  /**
   * Two codes that apply to that cart together (stackable), exactly as the cart answers them and with a letter in
   * them, one the platform does not know, and one whose validity period has not started yet.
   */
  discountCodes: {
    valid: [string, string]
    invalid: string
    notYetValid: string
  }
  /** A field the integration declares writable, taking a string. */
  writableField: string
  /** The port ships carts to several addresses: a port or cart that cannot split fails instead of skipping. */
  splits?: boolean
}

/** What every commerce integration's cart port does, whichever platform is behind it. */
export function describeCartPortContract(
  name: string,
  setup: CartPortContractSetup
) {
  const [first, second] = setup.discountCodes.valid
  const start = async () => {
    const service = await setup.service()
    return { service, cartId: await setup.newCart(service) }
  }
  const codesOf = (cart: Awaited<ReturnType<CartService['getCart']>>) =>
    (cart.discountCodes ?? []).map(({ code, applied }) => ({ code, applied }))
  const idOf = (cart: Awaited<ReturnType<CartService['getCart']>>) =>
    cart.discountCodes?.[0]?.id ?? 'no code on the cart'

  describe(`${name} cart port: discount codes`, () => {
    it('applies a code', async () => {
      const { service, cartId } = await start()

      await service.addDiscountCode(cartId, first)

      assert.deepEqual(codesOf(await service.getCart(cartId)), [
        { code: first, applied: true },
      ])
    })

    it('removes a code by its id', async () => {
      const { service, cartId } = await start()
      const applied = await service.addDiscountCode(cartId, first)

      await service.removeDiscountCode(cartId, idOf(applied))

      assert.deepEqual(codesOf(await service.getCart(cartId)), [])
    })

    it('holds one code at a time: a new code replaces the one named', async () => {
      const { service, cartId } = await start()
      const applied = await service.addDiscountCode(cartId, first)

      await service.addDiscountCode(cartId, second, {
        replaceDiscountCodeIds: [idOf(applied)],
      })

      assert.deepEqual(codesOf(await service.getCart(cartId)), [
        { code: second, applied: true },
      ])
    })

    it('holds a second code next to the first when none is named to replace', async () => {
      const { service, cartId } = await start()
      await service.addDiscountCode(cartId, first)

      await service.addDiscountCode(cartId, second)

      assert.deepEqual(codesOf(await service.getCart(cartId)), [
        { code: first, applied: true },
        { code: second, applied: true },
      ])
    })

    it('refuses a code checked against an older cart version', async () => {
      const { service, cartId } = await start()
      const checked = await service.getCart(cartId)
      await service.addDiscountCode(cartId, first)

      await assert.rejects(
        service.addDiscountCode(cartId, second, {
          expectedVersion: checked.version,
        }),
        { name: 'CartVersionConflictError' }
      )
      assert.deepEqual(codesOf(await service.getCart(cartId)), [
        { code: first, applied: true },
      ])
    })

    it('refuses an unknown code and leaves the cart without it', async () => {
      const { service, cartId } = await start()

      await assert.rejects(
        service.addDiscountCode(cartId, setup.discountCodes.invalid),
        { name: 'DiscountCodeError', reason: 'invalid' }
      )
      assert.deepEqual(codesOf(await service.getCart(cartId)), [])
    })

    it('matches a code only exactly as it was created', async () => {
      const { service, cartId } = await start()
      const otherCase =
        first === first.toLowerCase()
          ? first.toUpperCase()
          : first.toLowerCase()
      assert.notEqual(otherCase, first, `${first} has no letter to change`)

      await assert.rejects(service.addDiscountCode(cartId, otherCase), {
        name: 'DiscountCodeError',
        reason: 'invalid',
      })
      assert.deepEqual(codesOf(await service.getCart(cartId)), [])
    })

    it('refuses a code not valid yet as outside its validity period', async () => {
      const { service, cartId } = await start()

      await assert.rejects(
        service.addDiscountCode(cartId, setup.discountCodes.notYetValid),
        { name: 'DiscountCodeError', reason: 'outOfPeriod' }
      )
      assert.deepEqual(codesOf(await service.getCart(cartId)), [])
    })

    it('shows only the reduction applied, never more than the subtotal', async () => {
      const { service, cartId } = await start()
      await service.addDiscountCode(cartId, first)

      const { subtotal, discountAmount } = await service.addDiscountCode(
        cartId,
        second
      )

      const discount = discountAmount?.regularPriceInCents ?? 0
      assert.ok(
        discount <= subtotal.regularPriceInCents,
        `discount ${discount} exceeds subtotal ${subtotal.regularPriceInCents}`
      )
    })
  })

  describe(`${name} cart port: cart fields`, () => {
    it('declares the writable field', async () => {
      const service = await setup.service()

      assert.ok(
        service.writableCartFields.includes(setup.writableField),
        `${setup.writableField} is not declared writable`
      )
    })

    it('saves a field and reads it back with the cart', async () => {
      const { service, cartId } = await start()

      await service.setCartFields(cartId, { [setup.writableField]: 'Hello' })

      assert.deepEqual((await service.getCart(cartId)).fields, {
        [setup.writableField]: 'Hello',
      })
    })

    it('removes a field set to null', async () => {
      const { service, cartId } = await start()
      await service.setCartFields(cartId, { [setup.writableField]: 'Hello' })

      await service.setCartFields(cartId, { [setup.writableField]: null })

      assert.equal((await service.getCart(cartId)).fields, undefined)
    })
  })

  describe(`${name} cart port: shipping to several addresses`, () => {
    const address = (city: string) => ({
      firstName: 'Ada',
      lastName: 'Lovelace',
      streetName: 'Main Street 1',
      postalCode: '10115',
      city,
      country: 'DE',
      email: 'contract@example.com',
    })
    /** A splittable cart of 3 of one line, sent 2 to `home` and 1 to `gift`; none when the port cannot split. */
    const split = async () => {
      const { service, cartId } = await start()
      const cart = await service.getCart(cartId)
      const line = cart.lineItems[0]?.id ?? 'no line'
      if (!service.setShippingSplit || !cart.splittable) {
        assert.ok(
          !setup.splits,
          'the port claims the split, but it has no setShippingSplit or its cart is not splittable'
        )
        return undefined
      }
      await service.updateCartItem(cartId, line, 3)
      const splitCart = await service.setShippingSplit(cartId, [
        {
          key: 'home',
          address: address('Berlin'),
          lines: [{ lineItemId: line, quantity: 2 }],
        },
        {
          key: 'gift',
          address: address('Hamburg'),
          lines: [{ lineItemId: line, quantity: 1 }],
        },
      ])
      return { service, cartId, line, splitCart }
    }

    it('sends quantities of one line to two addresses, each with its own delivery method', async (t) => {
      const started = await split()
      if (!started) {
        return t.skip('the port or its carts cannot split')
      }
      const { service, cartId, line, splitCart } = started
      assert.deepEqual(
        splitCart.shippingSplit?.map(({ key, lines }) => [key, lines]),
        [
          ['home', [{ lineItemId: line, quantity: 2 }]],
          ['gift', [{ lineItemId: line, quantity: 1 }]],
        ]
      )

      for (const key of ['home', 'gift']) {
        const { shippingMethods } = await service.getShippingMethods(
          cartId,
          key
        )
        const methodId = shippingMethods.at(-1)?.id ?? 'no method'
        const cart = await service.setSplitShippingMethod!(
          cartId,
          key,
          methodId
        )
        assert.equal(
          cart.shippingSplit?.find((s) => s.key === key)?.shippingInfo
            ?.shippingMethodId,
          methodId
        )
      }
    })

    it('ships to one address again once the split is removed', async (t) => {
      const started = await split()
      if (!started) {
        return t.skip('the port or its carts cannot split')
      }
      const { service, cartId } = started

      const cart = await service.removeShippingSplit!(cartId)

      assert.equal(cart.shippingSplit, undefined)
      assert.equal(cart.shippingAddress?.city, 'Berlin')
    })
  })
}
