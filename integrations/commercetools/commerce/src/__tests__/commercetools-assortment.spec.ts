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
    : { posted: platform.cartPost.mock.calls.length === 1 }
}

describe('a store with an active inclusion selection', () => {
  afterEach(() => jest.restoreAllMocks())

  it('lists, finds, suggests and opens only the products of the selection', async () => {
    expect(
      await shown(fakePlatform(store({ selection: inclusion, active: true })))
    ).toEqual(everywhere(['shirt', 'pants']))
  })

  it("asks Product Search for the store's products by its id", async () => {
    const platform = fakePlatform(store({ selection: inclusion, active: true }))

    await shown(platform)

    expect(platform.searchBodies.length).toBeGreaterThan(0)
    for (const { query } of platform.searchBodies) {
      expect(query).toEqual({
        and: expect.arrayContaining([
          { exact: { field: 'stores', value: 'store-id' } },
        ]),
      })
    }
  })

  it('answers 404 for the page of a product outside the selection', async () => {
    const platform = fakePlatform(store({ selection: inclusion, active: true }))

    await expect(platform.product.getProduct('shoe')).rejects.toBeInstanceOf(
      NotFoundException
    )
  })

  it('shows only the variants the selection includes, and opens on the first of them for another', async () => {
    const platform = fakePlatform(store({ selection: inclusion, active: true }))

    expect(await variantIds(platform, 'shirt', '3')).toEqual({
      shown: ['1', '2'],
      selected: '1',
    })
  })

  it('refuses with 400 to add a product outside the selection to the cart, before commercetools is asked', async () => {
    const platform = fakePlatform(store({ selection: inclusion, active: true }))

    expect(await addToCart(platform, 'shoe')).toEqual({ refused: 400 })
    expect(platform.cartPost).not.toHaveBeenCalled()
  })

  it('refuses with 400 to add a variant the selection does not include', async () => {
    const platform = fakePlatform(store({ selection: inclusion, active: true }))

    expect(await addToCart(platform, 'shirt', '3')).toEqual({ refused: 400 })
  })

  it('adds a product and variant of the selection', async () => {
    expect(
      await addToCart(
        fakePlatform(store({ selection: inclusion, active: true })),
        'shirt',
        '2'
      )
    ).toEqual({ posted: true })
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

    expect(await variantIds(platform, 'shirt')).toEqual({
      shown: ['2', '3'],
      selected: '2',
    })
    expect(await addToCart(platform, 'shirt', '1')).toEqual({ refused: 400 })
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

    expect(await addToCart(platform, 'shirt')).toEqual({ posted: true })
    const [[{ body }]] = platform.cartPost.mock.calls as unknown as [
      [{ body: { actions: { variantId?: number }[] } }],
    ]
    expect(body.actions[0]?.variantId).toBe(2)
  })
})

describe('the assortment rules', () => {
  afterEach(() => jest.restoreAllMocks())

  it('a store without selections shows the whole catalog, with no store criterion in the search', async () => {
    const platform = fakePlatform(store())

    expect(await shown(platform)).toEqual(
      everywhere(['shirt', 'pants', 'shoe'])
    )
    expect(JSON.stringify(platform.searchBodies)).not.toContain('stores')
    expect(await addToCart(platform, 'shoe')).toEqual({ posted: true })
  })

  it('an active exclusion selection hides its products and excluded variants', async () => {
    const platform = fakePlatform(store({ selection: exclusion, active: true }))

    expect(await shown(platform)).toEqual(everywhere(['shirt', 'shoe']))
    expect((await variantIds(platform, 'shirt')).shown).toEqual(['1', '2'])
    expect(await addToCart(platform, 'pants')).toEqual({ refused: 400 })
    expect(await addToCart(platform, 'shirt', '3')).toEqual({ refused: 400 })
  })

  it('a store whose inclusion selections are all inactive shows no products', async () => {
    const platform = fakePlatform(
      store(
        { selection: inclusion, active: false },
        { selection: exclusion, active: false }
      )
    )

    expect(await shown(platform)).toEqual(everywhere([]))
    expect(await addToCart(platform, 'shirt')).toEqual({ refused: 400 })
  })

  it('a store whose exclusion selections are all inactive shows the whole catalog', async () => {
    const platform = fakePlatform(
      store({ selection: exclusion, active: false })
    )

    expect(await shown(platform)).toEqual(
      everywhere(['shirt', 'pants', 'shoe'])
    )
    expect(JSON.stringify(platform.searchBodies)).not.toContain('stores')
    expect(await addToCart(platform, 'pants')).toEqual({ posted: true })
  })

  it('only active selections count when one is active', async () => {
    expect(
      await shown(
        fakePlatform(
          store(
            { selection: inclusion, active: false },
            { selection: exclusion, active: true }
          )
        )
      )
    ).toEqual(everywhere(['shirt', 'shoe']))
  })

  it('exclusion wins over inclusion when both are active', async () => {
    expect(
      await shown(
        fakePlatform(
          store(
            { selection: inclusion, active: true },
            { selection: exclusion, active: true }
          )
        )
      )
    ).toEqual(everywhere(['shirt']))
  })
})
