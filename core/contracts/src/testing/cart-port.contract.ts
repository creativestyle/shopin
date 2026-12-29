import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { CartService } from '../core/data-source-interfaces'
import type { CartResponse, SetShippingAddressRequest } from '../cart/cart'

export interface CartPortContractSetup {
  /** The integration's cart port, as the BFF gets it. */
  service: () => CartService | Promise<CartService>
  /**
   * A new cart that discount codes can match and reduce (e.g. holding an item); returns its id. The code cases use it
   * without a delivery method, so the cap (the subtotal plus shipping) is its subtotal: that must be lower than the two
   * valid codes together, or the cap case proves nothing.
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
  /** An address the integration ships to; with it, the summary checks also cover shipping. */
  shippingAddress?: SetShippingAddressRequest
  /** A product the cart can add as a line. */
  product: () => { productId: string; variantId?: string }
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
  // The storefront's summary rows, all gross (tax included): the subtotal, the discount, full shipping, the total
  const assertSummaryAddsUp = (cart: CartResponse) => {
    const subtotal = cart.subtotal.regularPriceInCents
    const discount = cart.discountAmount?.regularPriceInCents ?? 0
    const onTotal = cart.discountOnTotal?.regularPriceInCents ?? 0
    const shipping = cart.shippingInfo?.price.regularPriceInCents ?? 0
    const reducedShipping =
      cart.shippingInfo?.price.discountedPriceInCents ?? shipping
    const shippingDiscount = shipping - reducedShipping

    assert.ok(
      reducedShipping >= 0 && reducedShipping <= shipping,
      `reduced shipping ${reducedShipping} is not within shipping ${shipping}`
    )
    assert.ok(onTotal >= 0, `discountOnTotal ${onTotal} is negative`)
    assert.ok(
      onTotal + shippingDiscount <= discount,
      `discountOnTotal ${onTotal} + shipping discount ${shippingDiscount} exceed discountAmount ${discount}, leaving a negative item discount`
    )
    assert.ok(
      discount <= subtotal + shipping,
      `discountAmount ${discount} exceeds subtotal ${subtotal} + full shipping ${shipping}, leaving a negative grand total`
    )
    assert.equal(
      subtotal - discount + shipping,
      cart.grandTotal.regularPriceInCents,
      'subtotal - discountAmount + full shipping is not the grand total'
    )
  }
  // The lines and the listed discounts behind those rows
  const assertDiscountsAddUp = (cart: CartResponse) => {
    const shipping = cart.shippingInfo?.price
    const rows = {
      total: cart.discountOnTotal?.regularPriceInCents ?? 0,
      shipping: shipping
        ? shipping.regularPriceInCents -
          (shipping.discountedPriceInCents ?? shipping.regularPriceInCents)
        : 0,
      items: cart.discountAmount?.regularPriceInCents ?? 0,
    }
    rows.items -= rows.total + rows.shipping

    assert.equal(
      cart.lineItems.reduce(
        (sum, { total }) =>
          sum + (total.discountedPriceInCents ?? total.regularPriceInCents),
        0
      ),
      cart.subtotal.regularPriceInCents - rows.items,
      'the lines do not add up to the subtotal minus the item discount'
    )
    const listed = { items: 0, shipping: 0, total: 0 }
    // A name is optional; the amount counts either way
    for (const { id, target, amount } of cart.discounts ?? []) {
      assert.ok(amount.regularPriceInCents > 0, `discount ${id} takes nothing`)
      listed[target] += amount.regularPriceInCents
    }
    assert.deepEqual(listed, rows, 'the discounts do not add up to their rows')
  }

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

    it('shows only the reduction applied, never more than the subtotal and shipping', async () => {
      const { service, cartId } = await start()
      await service.addDiscountCode(cartId, first)

      const { subtotal, shippingInfo, discountAmount } =
        await service.addDiscountCode(cartId, second)

      const discount = discountAmount?.regularPriceInCents ?? 0
      const charged =
        subtotal.regularPriceInCents +
        (shippingInfo?.price.regularPriceInCents ?? 0)
      assert.ok(
        discount <= charged,
        `discount ${discount} exceeds subtotal and shipping ${charged}`
      )
    })
  })

  describe(`${name} cart port: money fields`, () => {
    it('shows the discount the codes give, its parts within it and the summary adding up to the total', async () => {
      const { service, cartId } = await start()
      assertDiscountsAddUp(await service.getCart(cartId))
      await service.addDiscountCode(cartId, first)

      const cart = await service.addDiscountCode(cartId, second)

      const discount = cart.discountAmount?.regularPriceInCents ?? 0
      assert.ok(discount > 0, `the valid codes gave no discount (${discount})`)
      assertSummaryAddsUp(cart)
      assertDiscountsAddUp(cart)
    })

    it(
      'keeps the summary adding up to the total with shipping',
      { skip: !setup.shippingAddress && 'no shippingAddress in the setup' },
      async () => {
        const { service, cartId } = await start()
        await service.setShippingAddress(cartId, setup.shippingAddress!)
        const { shippingMethods } = await service.getShippingMethods(cartId)
        // The dearest method, so shipping counts in the sum
        const dearest = [...shippingMethods].sort(
          (a, b) => b.price.regularPriceInCents - a.price.regularPriceInCents
        )[0]
        assert.ok(dearest, 'no shipping method for the address')
        await service.setShippingMethod(cartId, {
          shippingMethodId: dearest.id,
        })
        await service.addDiscountCode(cartId, first)

        const cart = await service.addDiscountCode(cartId, second)

        assert.ok(cart.shippingInfo, 'the cart lost its shipping method')
        assertSummaryAddsUp(cart)
        assertDiscountsAddUp(cart)
      }
    )
  })

  describe(`${name} cart port: lines checked against a cart version`, () => {
    const lineOf = async (service: CartService, cartId: string) => {
      const { productId, variantId } = setup.product()
      const cart = await service.addToCart(cartId, productId, variantId)
      const line = cart.lineItems.find((item) => item.productId === productId)
      assert.ok(line, 'the added product has a line')
      return { checked: cart.version, lineItemId: line.id }
    }
    const linesOf = async (service: CartService, cartId: string) =>
      (await service.getCart(cartId)).lineItems.map(({ id, quantity }) => ({
        id,
        quantity,
      }))

    const current = async (service: CartService, cartId: string) => ({
      expectedVersion: (await service.getCart(cartId)).version,
    })
    const quantityOf = async (
      service: CartService,
      cartId: string,
      productId: string
    ) =>
      (await service.getCart(cartId)).lineItems
        .filter((item) => item.productId === productId)
        .reduce((sum, { quantity }) => sum + quantity, 0)

    it('adds when checked against the current cart version', async () => {
      const { service, cartId } = await start()
      const { productId, variantId } = setup.product()
      const before = await quantityOf(service, cartId, productId)

      await service.addToCart(
        cartId,
        productId,
        variantId,
        1,
        await current(service, cartId)
      )

      assert.equal(await quantityOf(service, cartId, productId), before + 1)
    })

    it('changes a quantity when checked against the current cart version', async () => {
      const { service, cartId } = await start()
      const { lineItemId } = await lineOf(service, cartId)

      await service.updateCartItem(
        cartId,
        lineItemId,
        3,
        await current(service, cartId)
      )

      assert.equal(
        (await linesOf(service, cartId)).find(({ id }) => id === lineItemId)
          ?.quantity,
        3
      )
    })

    it('removes a line when checked against the current cart version', async () => {
      const { service, cartId } = await start()
      const { lineItemId } = await lineOf(service, cartId)

      await service.removeCartItem(
        cartId,
        lineItemId,
        await current(service, cartId)
      )

      assert.ok(
        !(await linesOf(service, cartId)).some(({ id }) => id === lineItemId),
        'the line is gone'
      )
    })

    it('removes a code and a line although the known version is old', async () => {
      const { service, cartId } = await start()
      const { checked, lineItemId } = await lineOf(service, cartId)
      const old = { knownVersion: checked }
      const code = idOf(await service.addDiscountCode(cartId, first))

      await service.removeDiscountCode(cartId, code, old)
      await service.removeCartItem(cartId, lineItemId, old)

      const cart = await service.getCart(cartId)
      assert.deepEqual(codesOf(cart), [])
      assert.ok(!cart.lineItems.some(({ id }) => id === lineItemId))
    })

    it('refuses an add checked against an older cart version', async () => {
      const { service, cartId } = await start()
      const { checked } = await lineOf(service, cartId)
      await service.addToCart(cartId, setup.product().productId)
      const lines = await linesOf(service, cartId)
      const { productId, variantId } = setup.product()

      await assert.rejects(
        service.addToCart(cartId, productId, variantId, 1, {
          expectedVersion: checked,
        }),
        { name: 'CartVersionConflictError' }
      )
      assert.deepEqual(await linesOf(service, cartId), lines)
    })

    it('refuses a quantity change checked against an older cart version', async () => {
      const { service, cartId } = await start()
      const { checked, lineItemId } = await lineOf(service, cartId)
      await service.updateCartItem(cartId, lineItemId, 2)
      const lines = await linesOf(service, cartId)

      await assert.rejects(
        service.updateCartItem(cartId, lineItemId, 3, {
          expectedVersion: checked,
        }),
        { name: 'CartVersionConflictError' }
      )
      assert.deepEqual(await linesOf(service, cartId), lines)
    })

    it('refuses a removal checked against an older cart version', async () => {
      const { service, cartId } = await start()
      const { checked, lineItemId } = await lineOf(service, cartId)
      await service.updateCartItem(cartId, lineItemId, 2)
      const lines = await linesOf(service, cartId)

      await assert.rejects(
        service.removeCartItem(cartId, lineItemId, {
          expectedVersion: checked,
        }),
        { name: 'CartVersionConflictError' }
      )
      assert.deepEqual(await linesOf(service, cartId), lines)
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
