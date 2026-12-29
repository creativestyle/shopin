// The store assortment through the built BFF's routes, commerce served from commercetools by a local fake project.
// Run with `npm run test:routes` after setup installed commercetools commerce and `nest build` built the BFF.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { CATEGORIES } from '@core/integration-kit'
import {
  assortmentWorld,
  FAKE_ENV,
  serveFakeCommercetools,
  TIERED_SLUG,
  type FakeRequest,
  type FakeSelection,
  type FakeStore,
} from './support/fake-commercetools'

const REPO = resolve(__dirname, '../../../../..')
const BFF = resolve(REPO, 'apps/bff')
const BFF_MAIN = resolve(BFF, 'dist/main.js')

/** What each category may be served by here: only this fake and the mock, search by commerce itself */
const SERVED_BY: Record<string, string[]> = {
  commerce: ['commercetools', 'mock'],
  auth: ['commercetools', 'mock'],
  search: [],
}

/** Why the routes cannot run on the shop config setup wrote, if they cannot */
function skipReason(): string | undefined {
  if (!existsSync(BFF_MAIN)) {
    return 'the BFF is not built (nest build in apps/bff)'
  }
  const read = spawnSync(
    process.execPath,
    ['-p', "JSON.stringify(require('@config/shop').config)"],
    { cwd: BFF, encoding: 'utf8' }
  )
  if (read.status !== 0) {
    return `the shop config cannot be read: ${read.stderr}`
  }
  type Choice = string | { use: string }
  const config = JSON.parse(read.stdout) as Record<string, unknown>
  const ids = (category: string) =>
    [(config[category] ?? []) as Choice | Choice[]]
      .flat()
      .map((choice) => (typeof choice === 'object' ? choice.use : choice))
  if (ids('commerce')[0] !== 'commercetools') {
    return `commerce is served by ${ids('commerce')[0]}, not commercetools`
  }
  const other = [
    ...CATEGORIES,
    ...((config.categories ?? []) as string[]),
  ].flatMap((category) =>
    ids(category)
      .filter((id) => !(SERVED_BY[category] ?? ['mock']).includes(id))
      .map((id) => `${category}: ${id}`)
  )
  return other.length
    ? `needs search from commerce and the mock elsewhere (configured: ${other.join(', ')})`
    : undefined
}

const SKIP = skipReason()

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

/** Logs the port the BFF listens on, which it does not log itself */
const PORT_PRELOAD = `data:text/javascript,${encodeURIComponent(
  `import { Server } from 'node:net'
const listen = Server.prototype.listen
Server.prototype.listen = function (...args) {
  this.once('listening', () => process.stdout.write('\\nBFF-PORT ' + this.address().port + '\\n'))
  return listen.apply(this, args)
}`
)}`

/** The built BFF over a fake project with these stores; its environment names no other vendor. */
async function startShop(fakeStores: FakeStore[]) {
  const fake = await serveFakeCommercetools(assortmentWorld(...fakeStores))
  const key = () => randomBytes(32).toString('base64')
  const output: string[] = []
  const bff = spawn(process.execPath, ['--import', PORT_PRELOAD, BFF_MAIN], {
    cwd: BFF,
    env: {
      ...Object.fromEntries(
        ['PATH', 'HOME', 'TMPDIR'].flatMap((name) =>
          process.env[name] ? [[name, process.env[name]]] : []
        )
      ),
      COMMERCETOOLS_PROJECT_KEY: FAKE_ENV.COMMERCETOOLS_PROJECT_KEY,
      COMMERCETOOLS_CLIENT_ID: 'fake-client',
      COMMERCETOOLS_CLIENT_SECRET: 'fake-secret',
      COMMERCETOOLS_API_URL: fake.url,
      COMMERCETOOLS_AUTH_URL: fake.url,
      COMMERCETOOLS_STORE_KEYS: 'en-US:us-store,de-DE:eu-store',
      JWT_ENCRYPTION_KEY: key(),
      JWT_SIGNING_KEY: key(),
      CSRF_TOKEN_ENCRYPTION_KEY: key(),
      CSRF_TOKEN_SIGNING_KEY: key(),
      FRONTEND_URL: 'http://localhost:3000',
      BFF_RATE_LIMIT_ENABLED: 'false',
      LOG_LEVEL: 'warn',
      LOG_PRETTY_PRINT: 'false',
      PORT: '0',
    },
  })
  const exited = once(bff, 'exit')
  const stop = async () => {
    if (bff.exitCode === null && bff.signalCode === null) {
      bff.kill()
      await exited
    }
    await fake.close()
  }
  const port = await new Promise<string>((done, fail) => {
    const read = (chunk: Buffer) => {
      output.push(String(chunk))
      const found = /^BFF-PORT (\d+)$/m.exec(output.join(''))
      if (found) {
        done(found[1]!)
      }
    }
    bff.stdout.on('data', read)
    bff.stderr.on('data', read)
    void exited.then(() =>
      fail(new Error(`the BFF exited:\n${output.join('')}`))
    )
  }).catch(async (error: unknown) => {
    await stop()
    throw error
  })
  const base = `http://127.0.0.1:${port}/bff`
  const up = await fetch(`${base}/capabilities`)
  const { integrations } = (await up.json()) as {
    integrations: Record<string, string | null>
  }
  if (integrations.commerce !== 'commercetools' || integrations.search) {
    await stop()
    throw new Error(`served by ${JSON.stringify(integrations)}`)
  }
  return { base, fake, stop }
}

type Shop = Awaited<ReturnType<typeof startShop>>

/** A shopper of `language` on `shop`, keeping its cookies */
function shopper(shop: Shop, language: string) {
  const jar = new Map<string, string>()
  const send = async (path: string, init: Parameters<typeof fetch>[1] = {}) => {
    const response = await fetch(`${shop.base}${path}`, {
      ...init,
      headers: {
        'Accept-Language': language,
        'Content-Type': 'application/json',
        'Cookie': [...jar].map(([n, v]) => `${n}=${v}`).join('; '),
        ...init.headers,
      },
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [name, value] = cookie.split(';')[0]!.split('=')
      jar.set(name!, value ?? '')
    }
    return response
  }
  const json = async (path: string) =>
    (await (await send(path)).json()) as Record<string, unknown>
  const ids = (products: unknown) =>
    (products as { id: string }[]).map((p) => p.id)
  const write = async (method: 'POST' | 'PUT', path: string, body: object) => {
    const { token } = (await json('/csrf/token')) as { token: string }
    return send(path, {
      method,
      headers: { 'X-CSRF-Token': token },
      body: JSON.stringify(body),
    })
  }
  return {
    listing: async () =>
      ids((await json('/productCollection/slug/shirts/page')).productList),
    search: async () => {
      const found = await json('/productSearch?query=shirt')
      return { products: ids(found.products), suggestions: found.suggestions }
    },
    product: (slug: string) => send(`/product/slug/${slug}/page`),
    get: (path: string) => send(path),
    addToCart: (productId: string, variantId?: string, quantity = 1) =>
      write('POST', '/cart/items', { productId, variantId, quantity }),
    setQuantity: (lineItemId: string, quantity: number) =>
      write('PUT', '/cart/items', { lineItemId, quantity }),
  }
}

/** The variant of each line the BFF asked the fake to add */
const addedVariants = (requests: FakeRequest[]) =>
  requests
    .filter((r) => r.method === 'POST' && /\/carts\/./.test(r.path))
    .map(
      (r) =>
        (r.body as { actions: { variantId?: number }[] }).actions[0]?.variantId
    )

/** Stops the shop, failing on any call the fake could not answer */
async function endShop(shop: Shop | undefined) {
  try {
    assert.deepEqual(shop?.fake.unmatched, [])
  } finally {
    await shop?.stop()
  }
}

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

describe(
  'quantity price tiers through the BFF routes',
  { skip: SKIP ?? false },
  () => {
    let shop: Shop
    before(async () => {
      shop = await startShop(stores([], []))
    })
    after(() => endShop(shop))

    it('the product route lists the tiers of the selected price, ascending', async () => {
      const page = await shopper(shop, 'en-US').product(TIERED_SLUG)
      const { product } = (await page.json()) as {
        product: { price: { tiers?: unknown } }
      }

      assert.deepEqual(product.price.tiers, [
        { minimumQuantity: 5, unitPriceInCents: 2700 },
        { minimumQuantity: 10, unitPriceInCents: 2400 },
      ])
    })

    it('the cart route switches a line to the tier price at its minimum, and back below it', async () => {
      const us = shopper(shop, 'en-US')
      const cart = async () => {
        const { lineItems, subtotal } = (await (
          await us.get('/cart')
        ).json()) as {
          lineItems: { id: string; price: { regularPriceInCents: number } }[]
          subtotal: { regularPriceInCents: number }
        }
        const [line] = lineItems
        return {
          id: line!.id,
          unit: line!.price.regularPriceInCents,
          subtotal: subtotal.regularPriceInCents,
        }
      }

      assert.equal((await us.addToCart('prod-3', undefined, 4)).status, 201)
      const { id, ...added } = await cart()
      assert.deepEqual(added, { unit: 3000, subtotal: 12000 })
      for (const [quantity, unit] of [
        [5, 2700],
        [10, 2400],
        [4, 3000],
      ] as const) {
        assert.equal((await us.setQuantity(id, quantity)).status, 200)
        assert.deepEqual(await cart(), { id, unit, subtotal: unit * quantity })
      }
    })
  }
)
