import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { ShippingSplitError } from '@core/contracts/cart/cart'
import { fakeStores } from './fake-stores'
import { CartService, type CartApiResponse } from '..'
import { mapCartToResponse } from '../mappers/cart'
import {
  rebuildShipping,
  retargetLines,
  type ShippingEntry,
} from '../helpers/multiple-shipping'
import { resolveShippingMode } from '../config/shipping-mode'

const BERLIN = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
}
const HAMBURG = { ...BERLIN, city: 'Hamburg' }

const method = (id: string, centAmount: number) => ({
  shippingMethodName: `method-${id}`,
  price: { centAmount, currencyCode: 'EUR' },
  shippingMethod: { typeId: 'shipping-method' as const, id },
})

/** A `Multiple` cart of one line of 3: 2 to home, 1 to gift, each with its method. */
function splitCart(): CartApiResponse {
  return {
    id: 'cart-1',
    version: 7,
    shippingMode: 'Multiple',
    totalPrice: { centAmount: 3600, currencyCode: 'EUR' },
    lineItems: [
      {
        id: 'line-1',
        productId: 'p-1',
        quantity: 3,
        shippingDetails: {
          targets: [
            { addressKey: 'home', quantity: 2, shippingMethodKey: 'home' },
            { addressKey: 'gift', quantity: 1, shippingMethodKey: 'gift' },
          ],
        },
      },
    ],
    itemShippingAddresses: [
      { ...BERLIN, key: 'home' },
      { ...HAMBURG, key: 'gift' },
    ],
    shipping: [
      {
        shippingKey: 'home',
        shippingInfo: method('express', 300),
        shippingAddress: { ...BERLIN, key: 'home' },
      },
      {
        shippingKey: 'gift',
        shippingInfo: method('standard', 0),
        shippingAddress: { ...HAMBURG, key: 'gift' },
      },
    ],
  } as CartApiResponse
}

/** A `Multiple` cart shipping its line of 2 to its one address. */
function singleCart(): CartApiResponse {
  return {
    id: 'cart-1',
    version: 3,
    shippingMode: 'Multiple',
    totalPrice: { centAmount: 2300, currencyCode: 'EUR' },
    lineItems: [
      {
        id: 'line-1',
        productId: 'p-1',
        quantity: 2,
        shippingDetails: {
          targets: [
            {
              addressKey: '_single',
              quantity: 2,
              shippingMethodKey: '_single',
            },
          ],
        },
      },
    ],
    itemShippingAddresses: [{ ...BERLIN, key: '_single' }],
    shipping: [
      {
        shippingKey: '_single',
        shippingInfo: method('express', 300),
        shippingAddress: { ...BERLIN, key: '_single' },
      },
    ],
  } as CartApiResponse
}

describe('commercetools Multiple carts as the contract has them', () => {
  it('maps a split to its addresses, methods and the quantity sent to each', () => {
    const cart = mapCartToResponse(splitCart(), 'en-US')

    assert.equal(cart.splittable, true)
    assert.equal(cart.shippingInfo, undefined)
    assert.equal(cart.shippingAddress?.city, 'Berlin')
    assert.deepEqual(
      cart.shippingSplit?.map(({ key, address, shippingInfo, lines }) => [
        key,
        address.city,
        shippingInfo?.shippingMethodId,
        lines,
      ]),
      [
        ['home', 'Berlin', 'express', [{ lineItemId: 'line-1', quantity: 2 }]],
        [
          'gift',
          'Hamburg',
          'standard',
          [{ lineItemId: 'line-1', quantity: 1 }],
        ],
      ]
    )
  })

  it('maps the one address of a cart that is not split as its own address and method', () => {
    const cart = mapCartToResponse(singleCart(), 'en-US')

    assert.equal(cart.shippingSplit, undefined)
    assert.equal(cart.shippingAddress?.city, 'Berlin')
    assert.equal(cart.shippingInfo?.shippingMethodId, 'express')
  })

  it('maps a Single cart as before, not splittable', () => {
    const cart = mapCartToResponse(
      {
        id: 'cart-1',
        version: 1,
        totalPrice: { centAmount: 0, currencyCode: 'EUR' },
        shippingAddress: BERLIN,
        shippingInfo: method('standard', 0),
      } as CartApiResponse,
      'en-US'
    )

    assert.equal(cart.splittable, undefined)
    assert.equal(cart.shippingAddress?.city, 'Berlin')
    assert.equal(cart.shippingInfo?.shippingMethodId, 'standard')
  })
})

describe('rebuilding a Multiple cart shipping', () => {
  it('clears targets, methods and addresses before adding the new ones and their targets', () => {
    const entries: ShippingEntry[] = [
      {
        key: 'a',
        address: BERLIN,
        shippingMethodId: 'standard',
        lines: [{ lineItemId: 'line-1', quantity: 3 }],
      },
      { key: 'b', address: HAMBURG, lines: [] },
    ]

    const actions = rebuildShipping(splitCart(), entries)

    assert.deepEqual(
      actions.map((a) => a.action),
      [
        'setLineItemShippingDetails',
        'removeShippingMethod',
        'removeShippingMethod',
        'removeItemShippingAddress',
        'removeItemShippingAddress',
        'addItemShippingAddress',
        'addItemShippingAddress',
        'addShippingMethod',
        'setLineItemShippingDetails',
      ]
    )
    // the address without a method gets no quantity: commercetools takes none
    assert.deepEqual(actions.at(-1), {
      action: 'setLineItemShippingDetails',
      lineItemId: 'line-1',
      shippingDetails: {
        targets: [{ addressKey: 'a', quantity: 3, shippingMethodKey: 'a' }],
      },
    })
  })
})

describe('keeping a Multiple cart quantities sent after its lines change', () => {
  it('sends a raised line in full to the one address', () => {
    const cart = singleCart()
    const raised = {
      ...cart,
      lineItems: cart.lineItems?.map((l) => ({ ...l, quantity: 5 })),
    }

    assert.deepEqual(retargetLines(raised), [
      {
        action: 'setLineItemShippingDetails',
        lineItemId: 'line-1',
        shippingDetails: {
          targets: [
            {
              addressKey: '_single',
              quantity: 5,
              shippingMethodKey: '_single',
            },
          ],
        },
      },
    ])
  })

  it('takes a lowered line of a split from the last addresses first', () => {
    const cart = splitCart()
    const lowered = {
      ...cart,
      lineItems: cart.lineItems?.map((l) => ({ ...l, quantity: 2 })),
    }

    assert.deepEqual(retargetLines(lowered), [
      {
        action: 'setLineItemShippingDetails',
        lineItemId: 'line-1',
        shippingDetails: {
          targets: [
            { addressKey: 'home', quantity: 2, shippingMethodKey: 'home' },
          ],
        },
      },
    ])
  })

  it('changes nothing on lines already sent as they are', () => {
    assert.deepEqual(retargetLines(splitCart()), [])
    assert.deepEqual(retargetLines(singleCart()), [])
  })
})

/** The service over a cart read through the shopper's API; writes recorded per client. */
function createService(cart: CartApiResponse) {
  const shopperPosts = mock.fn((request: { body: { actions: unknown[] } }) => ({
    execute: async () => ({ body: { ...cart, version: cart.version + 1 } }),
    request,
  }))
  const serverPosts = mock.fn(
    (request: {
      body: { version: number; actions: { action: string }[] }
    }) => ({
      execute: async () => ({ body: { ...cart, version: cart.version + 1 } }),
      request,
    })
  )
  const results = [
    { id: 'standard', name: 'Standard', isDefault: true, zoneRates: [] },
    { id: 'express', name: 'Express', zoneRates: [] },
  ]
  const shopper = {
    me: () => ({
      carts: () => ({
        withId: () => ({
          get: () => ({ execute: async () => ({ body: cart }) }),
          post: shopperPosts,
        }),
      }),
    }),
    shippingMethods: () => ({
      matchingCartLocation: () => ({
        get: () => ({ execute: async () => ({ body: { results } }) }),
      }),
    }),
  }
  const server = {
    carts: () => ({ withId: () => ({ post: serverPosts }) }),
  }
  const service = new CartService(
    { getClient: async () => shopper } as never,
    { getClient: () => server } as never,
    { getCurrentLanguage: () => 'de-DE' } as never,
    fakeStores()
  )
  return { service, shopperPosts, serverPosts }
}

const SPLIT = [
  {
    key: 'home',
    address: { ...BERLIN, email: 'ada@example.com' },
    lines: [{ lineItemId: 'line-1', quantity: 2 }],
  },
  {
    key: 'gift',
    address: { ...HAMBURG, email: 'ada@example.com' },
    lines: [{ lineItemId: 'line-1', quantity: 1 }],
  },
]

describe('commercetools CartService split', () => {
  it('sends the split with the shop client at the version read as the shopper, each address with its default method', async () => {
    const { service, shopperPosts, serverPosts } = createService(splitCart())

    await service.setShippingSplit('cart-1', SPLIT)

    assert.equal(shopperPosts.mock.callCount(), 0)
    const sent = serverPosts.mock.calls[0]?.arguments[0].body
    assert.equal(sent?.version, 7)
    assert.deepEqual(
      sent?.actions
        .filter(({ action }) => action === 'addShippingMethod')
        .map((a) => [
          (a as { shippingKey?: string }).shippingKey,
          (a as { shippingMethod?: { id: string } }).shippingMethod?.id,
        ]),
      [
        ['home', 'standard'],
        ['gift', 'standard'],
      ]
    )
  })

  it('refuses a Single cart as not splittable', async () => {
    const { service, serverPosts } = createService({
      ...singleCart(),
      shippingMode: 'Single',
    })

    await assert.rejects(
      service.setShippingSplit('cart-1', SPLIT),
      (error) =>
        error instanceof ShippingSplitError && error.reason === 'notSplittable'
    )
    assert.equal(serverPosts.mock.callCount(), 0)
  })

  it('refuses more of a line than the cart holds', async () => {
    const { service } = createService(singleCart())

    await assert.rejects(
      service.setShippingSplit('cart-1', SPLIT),
      (error) =>
        error instanceof ShippingSplitError && error.reason === 'overAssigned'
    )
  })

  it('sets the first address of a cart with no method through the shopper API alone', async () => {
    const fresh = {
      ...singleCart(),
      lineItems: singleCart().lineItems?.map((line) => ({
        ...line,
        shippingDetails: undefined,
      })),
      itemShippingAddresses: [],
      shipping: [],
    }
    const { service, shopperPosts, serverPosts } = createService(fresh)

    await service.setShippingAddress('cart-1', {
      ...BERLIN,
      email: 'ada@example.com',
    })

    assert.equal(serverPosts.mock.callCount(), 0)
    assert.deepEqual(shopperPosts.mock.calls[0]?.arguments[0].body.actions, [
      {
        action: 'addItemShippingAddress',
        address: { ...BERLIN, email: 'ada@example.com', key: '_single' },
      },
    ])
  })
})

describe('commercetools shippingMode option', () => {
  it('is Multiple unless the shop config says Single', () => {
    assert.equal(resolveShippingMode(undefined), 'Multiple')
    assert.equal(resolveShippingMode('Single'), 'Single')
    assert.throws(() => resolveShippingMode('multiple'), /must be 'Multiple'/)
  })
})
