import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { BadRequestException, NotFoundException } from '@nestjs/common'
import {
  fakePlatform,
  type FakeSelection,
  type FakeStore,
} from './fake-assortment-platform'

const inclusion: FakeSelection = {
  id: 'sel-in',
  mode: 'Individual',
  assignments: [
    {
      productId: 'shirt',
      variantSelection: { type: 'includeOnly', skus: ['SHIRT-S', 'SHIRT-M'] },
    },
    { productId: 'pants' },
  ],
}

const exclusion: FakeSelection = {
  id: 'sel-ex',
  mode: 'IndividualExclusion',
  assignments: [
    { productId: 'pants' },
    { productId: 'shirt', variantExclusion: { skus: ['SHIRT-L'] } },
  ],
}

const store = (...selections: FakeStore['selections']): FakeStore => ({
  id: 'store-id',
  key: 'us-store',
  selections,
})

/** What the shopper sees of the store's assortment: listing, search, suggestions, and which product pages open */
async function shown(platform: ReturnType<typeof fakePlatform>) {
  const ids = (products: { id: string }[]) => products.map((p) => p.id)
  const opens = async (slug: string) =>
    platform.product.getProduct(slug).then(
      () => true,
      (err: unknown) => {
        if (err instanceof NotFoundException) {
          return false
        }
        throw err
      }
    )
  const pages = await Promise.all(['shirt', 'pants', 'shoe'].map(opens))
  return {
    listing: ids(
      (await platform.collection.getProductCollection('shirts')).productList
    ),
    search: ids(
      (await platform.search.searchProducts({ query: '', faceted: true }))
        .products
    ),
    suggest: ids(
      (await platform.search.searchProducts({ query: '' })).products
    ),
    pages: ['shirt', 'pants', 'shoe'].filter((_, i) => pages[i]),
  }
}

const everywhere = (ids: string[]) => ({
  listing: ids,
  search: ids,
  suggest: ids,
  pages: ids,
})

const variantIds = async (
  platform: ReturnType<typeof fakePlatform>,
  slug: string,
  variantId?: string
) => {
  const { product } = await platform.product.getProduct(slug, variantId)
  return {
    shown: product.variants?.map((v) => v.id),
    selected: product.variantId,
  }
}

/** addToCart: the refusal, or that the line went to commercetools */
async function addToCart(
  platform: ReturnType<typeof fakePlatform>,
  productId: string,
  variantId?: string
) {
  const error = await platform.cart
    .addToCart('cart-1', productId, variantId, 1)
    .then(
      () => undefined,
      (err: unknown) => err
    )
  return error instanceof BadRequestException
    ? { refused: error.getStatus() }
    : { posted: platform.cartPost.mock.callCount() === 1 }
}

describe('a store with an active inclusion selection', () => {
  afterEach(() => mock.restoreAll())

  it('lists, finds, suggests and opens only the products of the selection', async () => {
    assert.deepEqual(
      await shown(fakePlatform(store({ selection: inclusion, active: true }))),
      everywhere(['shirt', 'pants'])
    )
  })

  it("asks Product Search for the store's products by its id", async () => {
    const platform = fakePlatform(store({ selection: inclusion, active: true }))

    await shown(platform)

    assert.ok(platform.searchBodies.length > 0)
    for (const { query } of platform.searchBodies) {
      assert.ok(
        (query.and as unknown[]).some((part) =>
          isDeepStrictEqual(part, {
            exact: { field: 'stores', value: 'store-id' },
          })
        )
      )
    }
  })

  it('answers 404 for the page of a product outside the selection', async () => {
    const platform = fakePlatform(store({ selection: inclusion, active: true }))

    await assert.rejects(platform.product.getProduct('shoe'), NotFoundException)
  })

  it('shows only the variants the selection includes, and opens on the first of them for another', async () => {
    const platform = fakePlatform(store({ selection: inclusion, active: true }))

    assert.deepEqual(await variantIds(platform, 'shirt', '3'), {
      shown: ['1', '2'],
      selected: '1',
    })
  })

  it('refuses with 400 to add a product outside the selection to the cart, before commercetools is asked', async () => {
    const platform = fakePlatform(store({ selection: inclusion, active: true }))

    assert.deepEqual(await addToCart(platform, 'shoe'), { refused: 400 })
    assert.equal(platform.cartPost.mock.callCount(), 0)
  })

  it('refuses with 400 to add a variant the selection does not include', async () => {
    const platform = fakePlatform(store({ selection: inclusion, active: true }))

    assert.deepEqual(await addToCart(platform, 'shirt', '3'), { refused: 400 })
  })

  it('adds a product and variant of the selection', async () => {
    assert.deepEqual(
      await addToCart(
        fakePlatform(store({ selection: inclusion, active: true })),
        'shirt',
        '2'
      ),
      { posted: true }
    )
  })

  it('shows all but the excluded variants of an includeAllExcept selection', async () => {
    const allExceptSmall: FakeSelection = {
      ...inclusion,
      assignments: [
        {
          productId: 'shirt',
          variantSelection: { type: 'includeAllExcept', skus: ['SHIRT-S'] },
        },
      ],
    }
    const platform = fakePlatform(
      store({ selection: allExceptSmall, active: true })
    )

    assert.deepEqual(await variantIds(platform, 'shirt'), {
      shown: ['2', '3'],
      selected: '2',
    })
    assert.deepEqual(await addToCart(platform, 'shirt', '1'), { refused: 400 })
  })

  it('adds the first offered variant when none is given and the master is not offered, as from a listing card', async () => {
    const platform = fakePlatform(
      store({
        selection: {
          ...inclusion,
          assignments: [
            {
              productId: 'shirt',
              variantSelection: {
                type: 'includeOnly',
                skus: ['SHIRT-M', 'SHIRT-L'],
              },
            },
          ],
        },
        active: true,
      })
    )

    assert.deepEqual(await addToCart(platform, 'shirt'), { posted: true })
    const [{ body }] = platform.cartPost.mock.calls[0]!.arguments
    assert.equal(body.actions[0]?.variantId, 2)
  })
})

describe('the assortment rules', () => {
  afterEach(() => mock.restoreAll())

  it('a store without selections shows the whole catalog, with no store criterion in the search', async () => {
    const platform = fakePlatform(store())

    assert.deepEqual(
      await shown(platform),
      everywhere(['shirt', 'pants', 'shoe'])
    )
    assert.ok(!JSON.stringify(platform.searchBodies).includes('stores'))
    assert.deepEqual(await addToCart(platform, 'shoe'), { posted: true })
  })

  it('an active exclusion selection hides its products and excluded variants', async () => {
    const platform = fakePlatform(store({ selection: exclusion, active: true }))

    assert.deepEqual(await shown(platform), everywhere(['shirt', 'shoe']))
    assert.deepEqual((await variantIds(platform, 'shirt')).shown, ['1', '2'])
    assert.deepEqual(await addToCart(platform, 'pants'), { refused: 400 })
    assert.deepEqual(await addToCart(platform, 'shirt', '3'), { refused: 400 })
  })

  it('a store whose inclusion selections are all inactive shows no products', async () => {
    const platform = fakePlatform(
      store(
        { selection: inclusion, active: false },
        { selection: exclusion, active: false }
      )
    )

    assert.deepEqual(await shown(platform), everywhere([]))
    assert.deepEqual(await addToCart(platform, 'shirt'), { refused: 400 })
  })

  it('a store whose exclusion selections are all inactive shows the whole catalog', async () => {
    const platform = fakePlatform(
      store({ selection: exclusion, active: false })
    )

    assert.deepEqual(
      await shown(platform),
      everywhere(['shirt', 'pants', 'shoe'])
    )
    assert.ok(!JSON.stringify(platform.searchBodies).includes('stores'))
    assert.deepEqual(await addToCart(platform, 'pants'), { posted: true })
  })

  it('only active selections count when one is active', async () => {
    assert.deepEqual(
      await shown(
        fakePlatform(
          store(
            { selection: inclusion, active: false },
            { selection: exclusion, active: true }
          )
        )
      ),
      everywhere(['shirt', 'shoe'])
    )
  })

  it('exclusion wins over inclusion when both are active', async () => {
    assert.deepEqual(
      await shown(
        fakePlatform(
          store(
            { selection: inclusion, active: true },
            { selection: exclusion, active: true }
          )
        )
      ),
      everywhere(['shirt'])
    )
  })
})
