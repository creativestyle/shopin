import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ShippingSplitError } from '@core/contracts/cart/cart'
import {
  addressesWithoutItems,
  addressesWithoutShippingMethod,
  unassignedQuantities,
} from '@core/contracts/cart/shipping-split'
import { createCartService } from './create-cart-service'

const ADDRESS = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
  email: 'ada@example.com',
}

/** A cart of 3 items at 10.00 split 2 to `home` and 1 to `gift`. */
async function splitCart() {
  const service = createCartService()
  const { id } = await service.createCart()
  const added = await service.addToCart(id, 'p-1', undefined, 3)
  const line = added.lineItems[0]?.id ?? ''
  const cart = await service.setShippingSplit(id, [
    {
      key: 'home',
      address: ADDRESS,
      lines: [{ lineItemId: line, quantity: 2 }],
    },
    {
      key: 'gift',
      address: { ...ADDRESS, city: 'Hamburg' },
      lines: [{ lineItemId: line, quantity: 1 }],
    },
  ])
  return { service, id, line, cart }
}

describe('shipping split allocation check', () => {
  it('returns what is left of each line once the addresses took their quantities', () => {
    const cart = {
      lineItems: [
        { id: 'a', quantity: 3 },
        { id: 'b', quantity: 2 },
        { id: 'c', quantity: 1 },
      ],
      shippingSplit: [
        {
          key: 'home',
          address: ADDRESS,
          lines: [
            { lineItemId: 'a', quantity: 1 },
            { lineItemId: 'b', quantity: 2 },
          ],
        },
        {
          key: 'gift',
          address: ADDRESS,
          lines: [{ lineItemId: 'a', quantity: 1 }],
        },
      ],
    } as unknown as Parameters<typeof unassignedQuantities>[0]

    assert.deepEqual(unassignedQuantities(cart), [
      { lineItemId: 'a', quantity: 1 },
      { lineItemId: 'c', quantity: 1 },
    ])
    assert.deepEqual(addressesWithoutShippingMethod(cart), ['home', 'gift'])
  })

  it('finds nothing unassigned on a cart that is not split', () => {
    assert.deepEqual(
      unassignedQuantities({
        lineItems: [{ id: 'a', quantity: 3 }],
      } as unknown as Parameters<typeof unassignedQuantities>[0]),
      []
    )
  })
})

describe('mock CartService shipping split', () => {
  it('adds the shipping of each address once to the total', async () => {
    const { service, id, cart } = await splitCart()
    assert.equal(cart.grandTotal.regularPriceInCents, 3000)
    assert.equal(cart.shippingInfo, undefined)

    await service.setSplitShippingMethod(id, 'home', 'express')
    const both = await service.setSplitShippingMethod(id, 'gift', 'express')
    assert.equal(both.grandTotal.regularPriceInCents, 3600)

    // choosing again replaces that address's shipping, it does not add to it
    const again = await service.setSplitShippingMethod(id, 'gift', 'standard')
    assert.equal(again.grandTotal.regularPriceInCents, 3300)
  })

  it('refuses more of a line than the cart holds', async () => {
    const { service, id, line } = await splitCart()

    await assert.rejects(
      service.setShippingSplit(id, [
        {
          key: 'home',
          address: ADDRESS,
          lines: [{ lineItemId: line, quantity: 3 }],
        },
        {
          key: 'gift',
          address: ADDRESS,
          lines: [{ lineItemId: line, quantity: 1 }],
        },
      ]),
      (error) =>
        error instanceof ShippingSplitError && error.reason === 'overAssigned'
    )
  })

  it('takes a lowered quantity from the last addresses first', async () => {
    const { service, id, line } = await splitCart()

    const lowered = await service.updateCartItem(id, line, 2)

    assert.deepEqual(
      lowered.shippingSplit?.map(({ lines }) => lines),
      [[{ lineItemId: line, quantity: 2 }], []]
    )
    assert.deepEqual(unassignedQuantities(lowered), [])
    // gift keeps its method but receives nothing: payment waits until the shopper splits again
    assert.deepEqual(addressesWithoutItems(lowered), ['gift'])
  })

  it('leaves a raised quantity unassigned', async () => {
    const { service, id, line } = await splitCart()

    const raised = await service.updateCartItem(id, line, 5)

    assert.deepEqual(unassignedQuantities(raised), [
      { lineItemId: line, quantity: 2 },
    ])
  })

  it('ends the split when one shipping method is set for the whole cart', async () => {
    const { service, id } = await splitCart()
    await service.setSplitShippingMethod(id, 'home', 'express')

    const single = await service.setShippingMethod(id, {
      shippingMethodId: 'standard',
    })

    assert.equal(single.shippingSplit, undefined)
    assert.equal(single.grandTotal.regularPriceInCents, 3000)
  })

  it('does not know shipping methods for an address the split does not have', async () => {
    const { service, id } = await splitCart()

    await assert.rejects(service.getShippingMethods(id, 'office'), {
      name: 'NotFoundException',
    })
  })
})
