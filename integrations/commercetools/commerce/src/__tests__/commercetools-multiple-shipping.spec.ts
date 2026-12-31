import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith } from '@core/contracts/testing/mock-calls'
import {
  CartVersionConflictError,
  ShippingSplitError,
} from '@core/contracts/cart/cart'
import { fakeStores } from './fake-stores'
import { CartService, type CartApiResponse } from '..'
import { mapCartToResponse } from '../mappers/cart'
import {
  rebuildShipping,
  retargetLines,
  type ShippingEntry,
} from '../helpers/multiple-shipping'
import { resolveShippingMode } from '../config/shipping-mode'
import { descriptor } from '../descriptor'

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
  price: { centAmount, currencyCode: 'EUR', fractionDigits: 2 },
  shippingMethod: { typeId: 'shipping-method' as const, id },
})

/** A `Multiple` cart of one line of 3: 2 to home, 1 to gift, each with its method. */
function splitCart(): CartApiResponse {
  return {
    id: 'cart-1',
    version: 7,
    shippingMode: 'Multiple',
    totalPrice: { centAmount: 3600, currencyCode: 'EUR', fractionDigits: 2 },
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
    totalPrice: { centAmount: 2300, currencyCode: 'EUR', fractionDigits: 2 },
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
        totalPrice: { centAmount: 0, currencyCode: 'EUR', fractionDigits: 2 },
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

  it('takes from the last added address first, whatever order commercetools lists the targets in', () => {
    const cart = splitCart()
    const lowered = {
      ...cart,
      lineItems: cart.lineItems?.map((l) => ({
        ...l,
        quantity: 2,
        // as commercetools answers them: by address key
        shippingDetails: {
          targets: [...(l.shippingDetails?.targets ?? [])].reverse(),
        },
      })),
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

/**
 * The service over a cart read through the shopper's API; writes recorded per client. `readError`: the shopper's read
 * fails with it (another shopper's cart); `afterWrite`: the cart the shopper's first write answers.
 */
function createService(
  cart: CartApiResponse,
  {
    readError,
    afterWrite,
    reads = [],
    shopperErrors = [],
    serverErrors = [],
  }: {
    readError?: unknown
    afterWrite?: CartApiResponse
    // what the shopper's reads find in turn, before the cart as last written
    reads?: CartApiResponse[]
    // what the shopper's and the shop's writes fail with in turn, before they answer
    shopperErrors?: unknown[]
    serverErrors?: unknown[]
  } = {}
) {
  let current = cart
  const answer = (version: number, errors: unknown[]) => {
    const error = errors.shift()
    if (error) {
      throw error
    }
    current = { ...(afterWrite ?? current), version: version + 1 }
    return { body: current }
  }
  const shopperPosts = mock.fn(
    (request: {
      body: { version: number; actions: { action: string }[] }
    }) => ({
      execute: async () => answer(request.body.version, shopperErrors),
    })
  )
  const serverPosts = mock.fn(
    (request: {
      body: { version: number; actions: { action: string }[] }
    }) => ({
      execute: async () => answer(request.body.version, serverErrors),
    })
  )
  const results = [
    { id: 'standard', name: 'Standard', isDefault: true, zoneRates: [] },
    { id: 'express', name: 'Express', zoneRates: [] },
  ]
  const shopper = {
    inStoreKeyWithStoreKeyValue: (): unknown => shopper,
    me: () => ({
      carts: () => ({
        withId: () => ({
          get: () => ({
            execute: async () => {
              if (readError) {
                throw readError
              }
              return { body: reads.shift() ?? current }
            },
          }),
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
  const serverInStore = mock.fn<(store: unknown) => unknown>(() => ({
    carts: () => ({ withId: () => ({ post: serverPosts }) }),
  }))
  const server = {
    inStoreKeyWithStoreKeyValue: serverInStore,
    productProjections: () => ({
      withId: () => ({
        get: () => ({
          execute: async () => ({
            body: { id: 'p-1', masterVariant: { id: 1 } },
          }),
        }),
      }),
    }),
  }
  const service = new CartService(
    { getClient: async () => shopper } as never,
    { getClient: () => server } as never,
    { getCurrentLanguage: () => 'de-DE' } as never,
    fakeStores()
  )
  const actionsSent = (posts: typeof shopperPosts) =>
    posts.mock.calls.map((c) => c.arguments[0].body.actions)
  return { service, shopperPosts, serverPosts, serverInStore, actionsSent }
}

/** commercetools' answer to a write at a version the cart has moved past */
const CONFLICT = {
  statusCode: 409,
  body: { errors: [{ code: 'ConcurrentModification' }] },
}

/** commercetools refusing a method for an address it cannot serve, as `message` says */
const refusal = (message: string) => ({
  statusCode: 400,
  message,
  body: { message, errors: [{ code: 'InvalidOperation', message }] },
})

/** commercetools' answer to a cart the session's shopper does not own */
const NOT_THEIRS = {
  statusCode: 404,
  body: { errors: [{ code: 'ResourceNotFound' }] },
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
    const { service, shopperPosts, serverPosts, serverInStore } =
      createService(splitCart())

    await service.setShippingSplit('cart-1', SPLIT)

    assert.equal(shopperPosts.mock.callCount(), 0)
    // in the language's Store, as every cart write
    assert.ok(calledWith(serverInStore, { storeKey: 'eu-store' }))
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
    assert.equal(descriptor.options.shippingMode?.default, 'Multiple')
    assert.equal(resolveShippingMode('Single'), 'Single')
    assert.throws(() => resolveShippingMode('multiple'), /must be 'Multiple'/)
  })
})

describe('commercetools shop-client writes for another shopper', () => {
  for (const [name, call] of [
    [
      'setShippingSplit',
      (s: CartService) => s.setShippingSplit('cart-1', SPLIT),
    ],
    [
      'setSplitShippingMethod',
      (s: CartService) => s.setSplitShippingMethod('cart-1', 'gift', 'express'),
    ],
    [
      'removeShippingSplit',
      (s: CartService) => s.removeShippingSplit('cart-1'),
    ],
  ] as const) {
    it(`${name}: a cart the shopper's own read does not find is never written`, async () => {
      const { service, serverPosts, shopperPosts } = createService(
        splitCart(),
        { readError: NOT_THEIRS }
      )

      await assert.rejects(call(service), { name: 'NotFoundException' })
      assert.equal(serverPosts.mock.callCount(), 0)
      assert.equal(shopperPosts.mock.callCount(), 0)
    })
  }
})

describe('commercetools CartService on Multiple carts', () => {
  it('sets the method of one split address, the other keeping its own', async () => {
    const { service, serverPosts } = createService(splitCart())

    await service.setSplitShippingMethod('cart-1', 'gift', 'express')

    const actions = serverPosts.mock.calls[0]?.arguments[0].body.actions ?? []
    assert.deepEqual(
      actions
        .filter(({ action }) => action === 'addShippingMethod')
        .map((a) => [
          (a as { shippingKey?: string }).shippingKey,
          (a as { shippingMethod?: { id: string } }).shippingMethod?.id,
        ]),
      [
        ['home', 'express'],
        ['gift', 'express'],
      ]
    )
  })

  it('does not know a split address the cart does not have', async () => {
    const { service, serverPosts } = createService(splitCart())

    await assert.rejects(
      service.setSplitShippingMethod('cart-1', 'office', 'express'),
      { name: 'NotFoundException' }
    )
    assert.equal(serverPosts.mock.callCount(), 0)
  })

  it('removes the split: its first address becomes the one address, its method chosen again', async () => {
    const { service, serverPosts } = createService(splitCart())

    await service.removeShippingSplit('cart-1')

    const actions = serverPosts.mock.calls[0]?.arguments[0].body.actions ?? []
    assert.deepEqual(
      actions
        .filter(({ action }) => action.startsWith('add'))
        .map((a) => [
          a.action,
          (a as { address?: { key: string; city: string } }).address?.key,
          (a as { address?: { city: string } }).address?.city,
        ]),
      [['addItemShippingAddress', '_single', 'Berlin']]
    )
  })

  it('sets one method for a split cart at its first address, every line in full', async () => {
    const { service, serverPosts } = createService(splitCart())

    await service.setShippingMethod('cart-1', { shippingMethodId: 'standard' })

    const actions = serverPosts.mock.calls[0]?.arguments[0].body.actions ?? []
    assert.deepEqual(actions.at(-1), {
      action: 'setLineItemShippingDetails',
      lineItemId: 'line-1',
      shippingDetails: {
        targets: [
          { addressKey: '_single', quantity: 3, shippingMethodKey: '_single' },
        ],
      },
    })
    assert.ok(
      actions.some(
        (a) =>
          a.action === 'addShippingMethod' &&
          (a as { shippingAddress?: { city: string } }).shippingAddress
            ?.city === 'Berlin'
      )
    )
  })

  it('keeps the method when the one address is saved again unchanged', async () => {
    const { service, serverPosts, shopperPosts } = createService(singleCart())

    await service.setShippingAddress('cart-1', {
      ...BERLIN,
      email: undefined,
    } as never)

    assert.equal(serverPosts.mock.callCount(), 0)
    assert.equal(shopperPosts.mock.callCount(), 0)
  })

  it('keeps the method for a new address, every line sent there', async () => {
    const { service, serverPosts } = createService(singleCart())

    await service.setShippingAddress('cart-1', {
      ...HAMBURG,
      email: 'ada@example.com',
    })

    const actions = serverPosts.mock.calls[0]?.arguments[0].body.actions ?? []
    const added = actions.find((a) => a.action === 'addShippingMethod') as
      | { shippingMethod: { id: string }; shippingAddress: { city: string } }
      | undefined
    assert.equal(added?.shippingMethod.id, 'express')
    assert.equal(added?.shippingAddress.city, 'Hamburg')
  })

  it('fits the targets before lowering a line, in one update at the version read', async () => {
    const { service, actionsSent, shopperPosts } = createService(splitCart())

    await service.updateCartItem('cart-1', 'line-1', 2)

    assert.equal(shopperPosts.mock.calls[0]?.arguments[0].body.version, 7)
    assert.deepEqual(
      actionsSent(shopperPosts)[0]?.map(({ action }) => action),
      ['setLineItemShippingDetails', 'changeLineItemQuantity']
    )
  })

  it('sends a raised line in full to the one address after raising it', async () => {
    const { service, actionsSent, shopperPosts } = createService(singleCart())

    await service.updateCartItem('cart-1', 'line-1', 5)

    assert.deepEqual(actionsSent(shopperPosts)[0], [
      { action: 'changeLineItemQuantity', lineItemId: 'line-1', quantity: 5 },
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

  it('sends the items an add brings to the one address, in a second update', async () => {
    const cart = singleCart()
    const { service, actionsSent, shopperPosts } = createService(cart, {
      afterWrite: {
        ...cart,
        lineItems: cart.lineItems?.map((l) => ({ ...l, quantity: 3 })),
      },
    })

    await service.addLineItems('cart-1', [{ productId: 'p-1', quantity: 1 }])

    assert.deepEqual(actionsSent(shopperPosts)[1], [
      {
        action: 'setLineItemShippingDetails',
        lineItemId: 'line-1',
        shippingDetails: {
          targets: [
            {
              addressKey: '_single',
              quantity: 3,
              shippingMethodKey: '_single',
            },
          ],
        },
      },
    ])
  })

  it('brings line targets up to date in the recalculation before payment', async () => {
    const cart = singleCart()
    const unsent = {
      ...cart,
      lineItems: cart.lineItems?.map((l) => ({ ...l, quantity: 4 })),
    }
    const { service, actionsSent, shopperPosts } = createService(unsent)

    await service.getCart('cart-1', { recalculate: true, withInventory: false })

    assert.deepEqual(actionsSent(shopperPosts)[0], [
      { action: 'recalculate' },
      {
        action: 'setLineItemShippingDetails',
        lineItemId: 'line-1',
        shippingDetails: {
          targets: [
            {
              addressKey: '_single',
              quantity: 4,
              shippingMethodKey: '_single',
            },
          ],
        },
      },
    ])
  })
})

describe('commercetools Multiple cart shipping saving', () => {
  it("adds every method's saving once to the cart discount", () => {
    const cart = splitCart()
    const discounted = (centAmount: number) => ({
      value: { centAmount, currencyCode: 'EUR', fractionDigits: 2 },
    })
    const mapped = mapCartToResponse(
      {
        ...cart,
        shipping: cart.shipping?.map((s, index) => ({
          ...s,
          shippingInfo: {
            ...s.shippingInfo!,
            price: { centAmount: 500, currencyCode: 'EUR', fractionDigits: 2 },
            discountedPrice: discounted(index === 0 ? 200 : 300),
          },
        })),
      },
      'en-US'
    )

    // 500 - 200 and 500 - 300
    assert.equal(mapped.discountAmount?.regularPriceInCents, 500)
  })
})

describe('commercetools one address moving where its method cannot go', () => {
  for (const [why, message] of [
    [
      'no rate for the zone',
      "Shipping method 'express' does not contain a shipping rate for zone 'eu' and currency 'EUR'.",
    ],
    ['no zone for the country', "Zone for country 'GB' not found."],
  ] as const) {
    it(`saves the address without the method: ${why}`, async () => {
      const { service, serverPosts, actionsSent } = createService(
        singleCart(),
        { serverErrors: [refusal(message)] }
      )

      await service.setShippingAddress('cart-1', {
        ...HAMBURG,
        email: 'ada@example.com',
      })

      const [kept, alone] = actionsSent(serverPosts)
      // first with the method kept, refused; then the address alone
      assert.ok(kept?.some(({ action }) => action === 'addShippingMethod'))
      assert.ok(alone)
      assert.ok(!alone.some(({ action }) => action === 'addShippingMethod'))
      // no quantity sent to it until a method is chosen: targets only cleared
      assert.ok(
        alone
          .filter(({ action }) => action === 'setLineItemShippingDetails')
          .every((a) => !('shippingDetails' in a))
      )
      assert.deepEqual(
        alone
          .filter(({ action }) => action === 'addItemShippingAddress')
          .map((a) => (a as { address?: { city: string } }).address?.city),
        ['Hamburg']
      )
    })
  }
})

describe('commercetools line writes on a Multiple cart and the cart version', () => {
  it('refuses a cart past the version the caller read, before any write', async () => {
    const { service, shopperPosts } = createService(splitCart())

    await assert.rejects(
      service.updateCartItem('cart-1', 'line-1', 2, { expectedVersion: 6 }),
      CartVersionConflictError
    )
    assert.equal(shopperPosts.mock.callCount(), 0)
  })

  it("answers a conflict at the caller's version as a version conflict, after one write", async () => {
    const { service, shopperPosts } = createService(splitCart(), {
      shopperErrors: [CONFLICT],
    })

    await assert.rejects(
      service.updateCartItem('cart-1', 'line-1', 2, { expectedVersion: 7 }),
      CartVersionConflictError
    )
    assert.equal(shopperPosts.mock.callCount(), 1)
  })

  it('without a caller version, builds the targets again from a fresh read and sends them once more', async () => {
    const cart = splitCart()
    // meanwhile another write moved the split to 1 home, 2 gift
    const moved = {
      ...cart,
      version: 9,
      lineItems: cart.lineItems?.map((l) => ({
        ...l,
        shippingDetails: {
          targets: [
            { addressKey: 'home', quantity: 1, shippingMethodKey: 'home' },
            { addressKey: 'gift', quantity: 2, shippingMethodKey: 'gift' },
          ],
        },
      })),
    }
    const { service, shopperPosts, actionsSent } = createService(cart, {
      reads: [cart, cart, moved],
      shopperErrors: [CONFLICT],
    })

    await service.updateCartItem('cart-1', 'line-1', 2)

    assert.deepEqual(
      shopperPosts.mock.calls.map((c) => c.arguments[0].body.version),
      [7, 9]
    )
    assert.deepEqual(actionsSent(shopperPosts)[1]?.[0], {
      action: 'setLineItemShippingDetails',
      lineItemId: 'line-1',
      shippingDetails: {
        targets: [
          { addressKey: 'home', quantity: 1, shippingMethodKey: 'home' },
          { addressKey: 'gift', quantity: 1, shippingMethodKey: 'gift' },
        ],
      },
    })
  })
})
