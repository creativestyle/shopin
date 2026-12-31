import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mock } from 'node:test'
import {
  CartVersionConflictError,
  InsufficientStockError,
} from '@core/contracts/cart/cart'
import { fakeStores } from './fake-stores'
import { ownerScopedClient } from '../client/owner-scoped-client'
import { CartService, type CartApiResponse } from '..'

const cart = (version: number) =>
  ({
    id: 'cart-1',
    version,
    totalPrice: { centAmount: 2000, currencyCode: 'EUR', fractionDigits: 2 },
    discountCodes: [],
  }) as unknown as CartApiResponse

const conflict = {
  statusCode: 409,
  body: { errors: [{ code: 'ConcurrentModification' }] },
}
const noAnswer = { statusCode: 0, body: { name: 'NetworkError' } }
const timeout = { statusCode: 504 }
const refused = {
  statusCode: 400,
  body: { errors: [{ code: 'InvalidInput' }] },
}

/** A cart at `version` whose writes answer `posts` in turn; `reads` are the versions each read finds (or an error). */
function createService({
  posts,
  reads,
}: {
  posts: (object | 'ok')[]
  reads: (number | object)[]
}) {
  const post = mock.fn(
    (request: {
      body: { version: number }
      queryArgs?: { expand: string[] }
    }) => ({
      execute: async () => {
        const answer = posts.shift()
        if (answer !== 'ok') {
          throw answer
        }
        return { body: cart(request.body.version + 1) }
      },
    })
  )
  type Read = (request?: { queryArgs: { expand: string[] } }) => {
    execute: () => Promise<{ body: CartApiResponse }>
  }
  const get = mock.fn<Read>(() => ({
    execute: async () => {
      const read = reads.shift()
      if (typeof read !== 'number') {
        throw read
      }
      return { body: cart(read) }
    },
  }))
  const client = {
    inStoreKeyWithStoreKeyValue: (): unknown => client,
    me: () => ({ carts: () => ({ withId: () => ({ get, post }) }) }),
  }
  const service = new CartService(
    { getClient: async () => client } as never,
    {} as never,
    { getCurrentLanguage: () => 'en-US' } as never,
    fakeStores()
  )
  const versionsSent = () =>
    post.mock.calls.map((c) => c.arguments[0].body.version)
  /** What the last read expanded: the read cart goes back as the write's answer, so it expands as the write does. */
  const readExpand = () => get.mock.calls.at(-1)?.arguments[0]?.queryArgs.expand
  const writeExpand = () => post.mock.calls[0]?.arguments[0].queryArgs?.expand
  const readCount = () => get.mock.callCount()
  return { service, versionsSent, readExpand, writeExpand, readCount }
}

/** An unpinned cart write: the service reads the version itself. */
const write = (service: CartService) => service.addDiscountCode('cart-1', 'X')
/** A pinned cart write: the caller's version, kept. */
const pinnedWrite = (service: CartService) =>
  service.addDiscountCode('cart-1', 'X', { expectedVersion: 3 })

describe('a cart write and a version conflict', () => {
  it('is sent once more with the version read after the conflict', async () => {
    const { service, versionsSent } = createService({
      posts: [conflict, 'ok'],
      reads: [3, 4],
    })
    assert.equal((await write(service)).version, 5)
    assert.deepEqual(versionsSent(), [3, 4])
  })

  it('answers a second conflict as a conflict', async () => {
    const { service, versionsSent } = createService({
      posts: [conflict, conflict],
      reads: [3, 4],
    })
    await assert.rejects(write(service), CartVersionConflictError)
    assert.deepEqual(versionsSent(), [3, 4])
  })
})

describe('a cart write that failed without an answer', () => {
  for (const [name, failure] of [
    ['no answer', noAnswer],
    ['a timeout', timeout],
    ['a 502', { statusCode: 502 }],
  ] as const) {
    it(`${name}, the read shows it landed: the read cart, no second write`, async () => {
      const { service, versionsSent, readExpand, writeExpand } = createService({
        posts: [failure],
        reads: [3, 4],
      })
      assert.equal((await write(service)).version, 4)
      assert.deepEqual(versionsSent(), [3])
      assert.ok(writeExpand()?.length)
      assert.deepEqual(readExpand(), writeExpand())
    })
  }

  it('the read shows it did not land: sent exactly once more, at that version', async () => {
    const { service, versionsSent } = createService({
      posts: [noAnswer, 'ok'],
      reads: [3, 3],
    })
    assert.equal((await write(service)).version, 4)
    assert.deepEqual(versionsSent(), [3, 3])
  })

  it('the repeat gets no answer either: its error, and no third write', async () => {
    const { service, versionsSent } = createService({
      posts: [noAnswer, timeout, 'ok'],
      reads: [3, 3, 3],
    })
    await assert.rejects(write(service), (e) => e === timeout)
    assert.deepEqual(versionsSent(), [3, 3])
  })

  it('the first write lands late and the repeat meets a conflict: the cart read after it', async () => {
    const { service, versionsSent } = createService({
      posts: [timeout, conflict],
      reads: [3, 3, 4],
    })
    assert.equal((await write(service)).version, 4)
    assert.deepEqual(versionsSent(), [3, 3])
  })

  it("an API Extension's failure is neither read nor repeated, whatever its status", async () => {
    const { service, versionsSent } = createService({
      posts: [
        {
          statusCode: 504,
          body: { errors: [{ code: 'ExtensionNoResponse' }] },
        },
      ],
      // A read would find the version unmoved and send again
      reads: [3, 3],
    })
    await assert.rejects(write(service))
    assert.deepEqual(versionsSent(), [3])
  })

  it('the read fails too: the first error, nothing repeated', async () => {
    const { service, versionsSent } = createService({
      posts: [timeout],
      reads: [3, { statusCode: 503 }],
    })
    await assert.rejects(write(service), (e) => e === timeout)
    assert.deepEqual(versionsSent(), [3])
  })

  for (const [name, failure] of [
    ['a refusal (400)', refused],
    ['a rate limit (429)', { statusCode: 429 }],
  ] as const) {
    it(`${name} is neither read nor repeated`, async () => {
      const { service, versionsSent } = createService({
        posts: [failure],
        // A read would find the version unmoved and send again
        reads: [3, 3],
      })
      await assert.rejects(write(service))
      assert.deepEqual(versionsSent(), [3])
    })
  }

  it('pinned, the version did not move: sent once more with the pinned version', async () => {
    const { service, versionsSent } = createService({
      posts: [noAnswer, 'ok'],
      reads: [3],
    })
    assert.equal((await pinnedWrite(service)).version, 4)
    assert.deepEqual(versionsSent(), [3, 3])
  })

  it('pinned, the repeat meets a conflict: the first error, no success claimed', async () => {
    const { service, versionsSent } = createService({
      posts: [noAnswer, conflict],
      reads: [3],
    })
    await assert.rejects(pinnedWrite(service), (e) => e === noAnswer)
    assert.deepEqual(versionsSent(), [3, 3])
  })

  it('pinned, the version moved: the first error, no success claimed', async () => {
    const { service, versionsSent } = createService({
      posts: [noAnswer],
      reads: [4],
    })
    await assert.rejects(pinnedWrite(service), (e) => e === noAnswer)
    assert.deepEqual(versionsSent(), [3])
  })

  it('recalculate before payment: no answer, then the repeat meets a conflict: tried again on the version read now', async () => {
    const { service, versionsSent } = createService({
      posts: [noAnswer, conflict, 'ok'],
      reads: [3, 3, 4],
    })
    const cart = await service.getCart('cart-1', {
      recalculate: true,
      withInventory: false,
    })
    assert.equal(cart.version, 5)
    assert.deepEqual(versionsSent(), [3, 3, 4])
  })
})

describe('a cart write at a version the shop already read', () => {
  const writeAt = (
    service: CartService,
    version: number,
    reread = async (): Promise<number | undefined> => undefined
  ) =>
    service.updateCartWithActions(
      'cart-1',
      [{ action: 'addDiscountCode', code: 'X' }],
      false,
      undefined,
      { version, reread }
    )

  it('is sent at that version without reading the cart again', async () => {
    const { service, versionsSent, readCount } = createService({
      posts: ['ok'],
      reads: [],
    })

    await writeAt(service, 5)

    assert.deepEqual(versionsSent(), [5])
    assert.equal(readCount(), 0)
  })

  it('is sent once more at the current version when the cart moved on, as an unpinned write', async () => {
    const { service, versionsSent } = createService({
      posts: [conflict, 'ok'],
      reads: [8],
    })

    await writeAt(service, 5)

    assert.deepEqual(versionsSent(), [5, 8])
  })

  it('is sent once more at the version its reread found, without reading the cart again', async () => {
    const { service, versionsSent, readCount } = createService({
      posts: [conflict, 'ok'],
      reads: [],
    })

    await writeAt(service, 5, async () => 9)

    assert.deepEqual(versionsSent(), [5, 9])
    assert.equal(readCount(), 0)
  })

  it('is not sent again when its reread refuses it', async () => {
    const { service, versionsSent } = createService({
      posts: [conflict, 'ok'],
      reads: [],
    })
    const refusal = new InsufficientStockError(3)

    await assert.rejects(
      writeAt(service, 5, async () => {
        throw refusal
      }),
      (error) => error === refusal
    )
    assert.deepEqual(versionsSent(), [5])
  })
})

const address = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
  email: 'ada@example.com',
}

describe('a cart update that needs only the version, at one remembered from an earlier answer', () => {
  for (const [name, update] of [
    [
      'removes a line',
      (s: CartService, o: object) => s.removeCartItem('cart-1', 'line-1', o),
    ],
    [
      'sets the billing address',
      (s: CartService, o: object) => s.setBillingAddress('cart-1', address, o),
    ],
    [
      'removes a code',
      (s: CartService, o: object) => s.removeDiscountCode('cart-1', 'dc-1', o),
    ],
  ] as const) {
    it(`${name} without reading the cart`, async () => {
      const { service, versionsSent, readCount } = createService({
        posts: ['ok'],
        reads: [],
      })

      await update(service, { knownVersion: 5 })

      assert.deepEqual(versionsSent(), [5])
      assert.equal(readCount(), 0)
    })
  }

  const remove = (service: CartService) =>
    service.removeCartItem('cart-1', 'line-1', { knownVersion: 5 })

  it('is sent once more at the version read when the remembered one is old', async () => {
    const { service, versionsSent } = createService({
      posts: [conflict, 'ok'],
      reads: [8],
    })

    assert.equal((await remove(service)).version, 9)
    assert.deepEqual(versionsSent(), [5, 8])
  })

  for (const [name, posts, reads, sent] of [
    ['no answer, and the cart has moved', [noAnswer], [6], [5]],
    ['no answer, and the repeat is refused', [noAnswer, conflict], [5], [5, 5]],
  ] as [string, object[], number[], number[]][]) {
    it(`${name}: the error, no success claimed`, async () => {
      const { service, versionsSent } = createService({ posts, reads })

      await assert.rejects(remove(service), (e) => e === noAnswer)
      assert.deepEqual(versionsSent(), sent)
    })
  }
})

describe('a cart update that reads the cart for its shipping mode', () => {
  const method = { shippingMethodId: 'm-1' }
  for (const [name, update] of [
    ['a quantity', (s: CartService) => s.updateCartItem('c', 'l-1', 2)],
    ['the address', (s: CartService) => s.setShippingAddress('c', address)],
    ['the method', (s: CartService) => s.setShippingMethod('c', method)],
  ] as const) {
    it(`sends ${name} at the version of that one read`, async () => {
      const { service, versionsSent, readCount } = createService({
        posts: ['ok'],
        reads: [5],
      })

      await update(service)

      assert.deepEqual(versionsSent(), [5])
      assert.equal(readCount(), 1)
    })
  }
})

it('an address the kept shipping method cannot serve: sent again at the version read, a lost answer is an error', async () => {
  const noRate = { message: 'does not contain a shipping rate for zone' }
  const { service, versionsSent } = createService({
    posts: [noRate, noAnswer],
    reads: [5, 6],
  })

  const written = service.setShippingAddress('c', address)
  await assert.rejects(written, (e) => e === noAnswer)
  assert.deepEqual(versionsSent(), [5, 5])
})

it("a remembered version writes nothing to another shopper's cart (signed in elsewhere)", async () => {
  const post = mock.fn()
  const get = () => ({
    execute: async () => ({ body: { ...cart(5), anonymousId: 'other' } }),
  })
  const project = {
    inStoreKeyWithStoreKeyValue: (): unknown => project,
    carts: () => ({ withId: () => ({ get, post }) }),
    orders: () => ({}),
  }
  const client = ownerScopedClient(project as never, { anonymousId: 'me' })
  const service = new CartService(
    { getClient: async () => client } as never,
    {} as never,
    { getCurrentLanguage: () => 'en-US' } as never,
    fakeStores()
  )

  await assert.rejects(
    service.removeCartItem('cart-1', 'line-1', { knownVersion: 5 }),
    { statusCode: 404 }
  )
  assert.equal(post.mock.callCount(), 0)
})
