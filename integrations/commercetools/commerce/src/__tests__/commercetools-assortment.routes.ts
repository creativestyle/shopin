// The store assortment through the built BFF's routes, commerce served from commercetools by a local fake project.
// Run with `npm run test:routes` after setup installed commercetools commerce and `nest build` built the BFF.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type {
  FakeRequest,
  FakeSelection,
  FakeStore,
} from './support/fake-commercetools'
import {
  endShop,
  shopper,
  SKIP,
  startShop,
  type Shop,
} from './support/routes-shop'

const inclusion: FakeSelection = {
  id: 'sel-in',
  mode: 'Individual',
  assignments: [
    {
      productId: 'prod-1',
      variantSelection: { type: 'includeOnly', skus: ['SKU-1-S', 'SKU-1-M'] },
    },
    { productId: 'prod-2' },
  ],
}
const exclusion: FakeSelection = {
  id: 'sel-ex',
  mode: 'IndividualExclusion',
  assignments: [{ productId: 'prod-2' }],
}
const exclusionOfSmall: FakeSelection = {
  ...exclusion,
  assignments: [
    ...exclusion.assignments,
    { productId: 'prod-1', variantExclusion: { skus: ['SKU-1-S'] } },
  ],
}
/** en-US is served by us-store, de-DE by eu-store (the demo's keys, so a config with them agrees) */
const stores = (
  us: FakeStore['selections'],
  eu: FakeStore['selections']
): FakeStore[] => [
  { id: 'us-id', key: 'us-store', selections: us },
  { id: 'eu-id', key: 'eu-store', selections: eu },
]

/** The variant of each line the BFF asked the fake to add */
const addedVariants = (requests: FakeRequest[]) =>
  requests
    .filter((r) => r.method === 'POST' && /\/carts\/./.test(r.path))
    .map(
      (r) =>
        (r.body as { actions: { variantId?: number }[] }).actions[0]?.variantId
    )

describe(
  'store assortment through the BFF routes',
  { skip: SKIP ?? false },
  () => {
    describe('a store with an active inclusion selection, next to one without selections', () => {
      let shop: Shop
      before(async () => {
        shop = await startShop(
          stores([], [{ selection: inclusion, active: true }])
        )
      })
      after(() => endShop(shop))

      it('lists, finds and suggests only the selection’s products', async () => {
        const eu = shopper(shop, 'de-DE')

        assert.deepEqual(await eu.listing(), ['prod-1', 'prod-2'])
        assert.deepEqual(await eu.search(), {
          products: ['prod-1', 'prod-2'],
          suggestions: ['shirt', 'shirt 1', 'shirt 2'],
        })
        const searches = shop.fake.requests.filter(
          (r) => r.path === '/products/search'
        )
        assert.ok(
          JSON.stringify(searches).includes(
            '{"exact":{"field":"stores","value":"eu-id"}}'
          )
        )
      })

      it('opens a product of the selection with only its variants, and answers 404 outside it', async () => {
        const eu = shopper(shop, 'de-DE')

        const shirt = await eu.product('shirt-1')
        assert.equal(shirt.status, 200)
        const { product } = (await shirt.json()) as {
          product: { variants: { id: string }[] }
        }
        assert.deepEqual(
          product.variants.map((v) => v.id),
          ['1', '2']
        )
        assert.equal((await eu.product('shirt-3')).status, 404)
      })

      it('refuses with 400 to add a product or variant outside the selection, and adds one of it', async () => {
        const eu = shopper(shop, 'de-DE')

        assert.equal((await eu.addToCart('prod-3')).status, 400)
        assert.equal((await eu.addToCart('prod-1', '3')).status, 400)
        assert.deepEqual(addedVariants(shop.fake.requests), [])
        assert.equal((await eu.addToCart('prod-1', '2')).status, 201)
        assert.equal((await eu.addToCart('prod-1')).status, 201)
        assert.deepEqual(addedVariants(shop.fake.requests), [2, 1])
      })

      it('shows the whole catalog in the store without selections, with no store criterion', async () => {
        const us = shopper(shop, 'en-US')
        const before = shop.fake.requests.length

        assert.deepEqual(await us.listing(), ['prod-1', 'prod-2', 'prod-3'])
        assert.ok(
          ((await us.search()).suggestions as string[]).includes('shirt 3')
        )
        assert.equal((await us.product('shirt-3')).status, 200)
        assert.ok(
          !JSON.stringify(shop.fake.requests.slice(before)).includes('"stores"')
        )
      })
    })

    describe('the other assortment rules, through the listing', () => {
      let shop: Shop
      before(async () => {
        shop = await startShop(
          stores(
            [{ selection: exclusionOfSmall, active: true }],
            [
              { selection: inclusion, active: false },
              { selection: exclusion, active: false },
            ]
          )
        )
      })
      after(() => endShop(shop))

      it('an active exclusion selection hides its products and variants; an add without a variant gets the first offered one', async () => {
        const us = shopper(shop, 'en-US')

        assert.deepEqual(await us.listing(), ['prod-1', 'prod-3'])
        assert.equal((await us.product('shirt-2')).status, 404)
        assert.equal((await us.addToCart('prod-2')).status, 400)
        assert.equal((await us.addToCart('prod-1')).status, 201)
        assert.deepEqual(addedVariants(shop.fake.requests), [2])
      })

      it('a store whose inclusion selections are all inactive shows no products', async () => {
        const eu = shopper(shop, 'de-DE')

        assert.deepEqual(await eu.listing(), [])
        assert.equal((await eu.product('shirt-1')).status, 404)
        assert.equal((await eu.addToCart('prod-1')).status, 400)
      })
    })

    describe('inactive exclusion selections', () => {
      let shop: Shop
      before(async () => {
        shop = await startShop(
          stores(
            [{ selection: exclusion, active: false }],
            [
              { selection: inclusion, active: true },
              { selection: exclusion, active: true },
            ]
          )
        )
      })
      after(() => endShop(shop))

      it('leave the whole catalog', async () => {
        assert.deepEqual(await shopper(shop, 'en-US').listing(), [
          'prod-1',
          'prod-2',
          'prod-3',
        ])
      })

      it('exclusion wins over inclusion when both are active', async () => {
        assert.deepEqual(await shopper(shop, 'de-DE').listing(), ['prod-1'])
      })
    })

    describe('the same catalog on a Modular project, next to a Classic one', () => {
      const shops: Shop[] = []
      before(async () => {
        const selections = stores([], [{ selection: inclusion, active: true }])
        shops.push(await startShop(selections))
        shops.push(await startShop(selections, [], undefined, 'Modular'))
      })
      after(() => Promise.all(shops.map(endShop)))

      it('answers listing, search and product page alike', async () => {
        const paths = [
          '/productCollection/slug/shirts/page',
          '/productSearch?query=shirt',
          '/product/slug/shirt-1/page?variantId=2',
          '/product/slug/shirt-3/page',
        ]
        const [classic, modular] = await Promise.all(
          shops.map(async (shop) => {
            const pages = paths.map(shopper(shop, 'de-DE').get)
            return Promise.all(
              (await Promise.all(pages)).map((r) =>
                r.ok ? r.json() : r.status
              )
            )
          })
        )
        assert.deepEqual(modular, classic)
        assert.equal(modular?.[3], 404)
        assert.deepEqual(
          shops.map(({ fake }) =>
            fake.requests.some((r) => r.path.startsWith('/variant-projections'))
          ),
          [false, true]
        )
      })

      it('adds the chosen variant, the first offered without one, and refuses an excluded one', async () => {
        for (const shop of shops) {
          const eu = shopper(shop, 'de-DE')
          assert.equal((await eu.addToCart('prod-1', '2')).status, 201)
          assert.equal((await eu.addToCart('prod-1')).status, 201)
          assert.equal((await eu.addToCart('prod-1', '3')).status, 400)
          assert.deepEqual(addedVariants(shop.fake.requests), [2, 1])
        }
      })
    })

    describe('a store whose read fails before it was ever read', () => {
      let shop: Shop
      before(async () => {
        const [us, eu] = stores([], [{ selection: inclusion, active: true }])
        shop = await startShop([us!, { ...eu!, failsWith: 500 }])
      })
      after(() => endShop(shop))

      it('answers 502 for its listing, search and product page, never the whole catalog or a 404', async () => {
        const eu = shopper(shop, 'de-DE')

        for (const path of [
          '/productCollection/slug/shirts/page',
          '/productSearch?query=shirt',
          '/product/slug/shirt-3/page',
        ]) {
          assert.equal((await eu.get(path)).status, 502, path)
        }
        assert.equal((await eu.addToCart('prod-3')).status, 502)
      })

      it('leaves the other store serving', async () => {
        assert.deepEqual(await shopper(shop, 'en-US').listing(), [
          'prod-1',
          'prod-2',
          'prod-3',
        ])
      })
    })
  }
)
