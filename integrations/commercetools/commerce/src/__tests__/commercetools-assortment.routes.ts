// The store assortment through the built BFF's routes, commerce served from commercetools by a local fake project.
// Run with `npm run test:routes` after setup installed commercetools commerce and `nest build` built the BFF.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { FakeSelection, FakeStore } from './fake-assortment-platform'
import {
  FAKE_PROJECT,
  startFakeCommercetools,
  type FakeRequest,
} from './fake-assortment-server'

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
  const other = Object.keys(config)
    .filter((category) => !['demo', 'categories'].includes(category))
    .flatMap((category) =>
      ids(category)
        .filter((id) => !(SERVED_BY[category] ?? ['mock']).includes(id))
        .map((id) => `${category}: ${id}`)
    )
  return other.length
    ? `needs search from commerce and the mock elsewhere (configured: ${other.join(', ')})`
    : undefined
}

const SKIP = skipReason()
const routes = SKIP ? describe.skip : describe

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
  assignments: [{ productId: 'pants' }],
}
const exclusionOfSmall: FakeSelection = {
  ...exclusion,
  assignments: [
    ...exclusion.assignments,
    { productId: 'shirt', variantExclusion: { skus: ['SHIRT-S'] } },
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
  const fake = await startFakeCommercetools(fakeStores)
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
      COMMERCETOOLS_PROJECT_KEY: FAKE_PROJECT,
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
  return {
    listing: async () =>
      ids((await json('/productCollection/slug/shirts/page')).productList),
    search: async () => {
      const found = await json('/productSearch?query=sum')
      return { products: ids(found.products), suggestions: found.suggestions }
    },
    product: (slug: string) => send(`/product/slug/${slug}/page`),
    addToCart: async (productId: string, variantId?: string) => {
      const { token } = (await json('/csrf/token')) as { token: string }
      return send('/cart/items', {
        method: 'POST',
        headers: { 'X-CSRF-Token': token },
        body: JSON.stringify({ productId, variantId, quantity: 1 }),
      })
    },
  }
}

/** The variant of each line the BFF asked the fake to add */
const addedVariants = (requests: FakeRequest[]) =>
  requests
    .filter((r) => r.method === 'POST' && /\/me\/carts\/./.test(r.path))
    .map(
      (r) =>
        (r.body as { actions: { variantId?: number }[] }).actions[0]?.variantId
    )

/** Stops the shop, failing on any call the fake could not answer */
async function endShop(shop: Shop | undefined) {
  try {
    expect(shop?.fake.unmatched).toEqual([])
  } finally {
    await shop?.stop()
  }
}

routes(
  `store assortment through the BFF routes${SKIP ? ` (skipped: ${SKIP})` : ''}`,
  () => {
    describe('a store with an active inclusion selection, next to one without selections', () => {
      let shop: Shop
      beforeAll(async () => {
        shop = await startShop(
          stores([], [{ selection: inclusion, active: true }])
        )
      })
      afterAll(() => endShop(shop))

      it('lists, finds and suggests only the selection’s products', async () => {
        const eu = shopper(shop, 'de-DE')

        expect(await eu.listing()).toEqual(['shirt', 'pants'])
        expect(await eu.search()).toEqual({
          products: ['shirt', 'pants'],
          suggestions: ['summer', 'summer shirt', 'summer pants'],
        })
        const searches = shop.fake.requests.filter((r) =>
          r.path.endsWith('/products/search')
        )
        expect(JSON.stringify(searches)).toContain(
          '{"exact":{"field":"stores","value":"eu-id"}}'
        )
      })

      it('opens a product of the selection with only its variants, and answers 404 outside it', async () => {
        const eu = shopper(shop, 'de-DE')

        const shirt = await eu.product('shirt')
        expect(shirt.status).toBe(200)
        const { product } = (await shirt.json()) as {
          product: { variants: { id: string }[] }
        }
        expect(product.variants.map((v) => v.id)).toEqual(['1', '2'])
        expect((await eu.product('shoe')).status).toBe(404)
      })

      it('refuses with 400 to add a product or variant outside the selection, and adds one of it', async () => {
        const eu = shopper(shop, 'de-DE')

        expect((await eu.addToCart('shoe')).status).toBe(400)
        expect((await eu.addToCart('shirt', '3')).status).toBe(400)
        expect(addedVariants(shop.fake.requests)).toEqual([])
        expect((await eu.addToCart('shirt', '2')).status).toBe(201)
        expect((await eu.addToCart('shirt')).status).toBe(201)
        expect(addedVariants(shop.fake.requests)).toEqual([2, 1])
      })

      it('shows the whole catalog in the store without selections, with no store criterion', async () => {
        const us = shopper(shop, 'en-US')
        const before = shop.fake.requests.length

        expect(await us.listing()).toEqual(['shirt', 'pants', 'shoe'])
        expect((await us.search()).suggestions).toContain('summer shoe')
        expect((await us.product('shoe')).status).toBe(200)
        expect(JSON.stringify(shop.fake.requests.slice(before))).not.toContain(
          '"stores"'
        )
      })
    })

    describe('the other assortment rules, through the listing', () => {
      let shop: Shop
      beforeAll(async () => {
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
      afterAll(() => endShop(shop))

      it('an active exclusion selection hides its products and variants; an add without a variant gets the first offered one', async () => {
        const us = shopper(shop, 'en-US')

        expect(await us.listing()).toEqual(['shirt', 'shoe'])
        expect((await us.product('pants')).status).toBe(404)
        expect((await us.addToCart('pants')).status).toBe(400)
        expect((await us.addToCart('shirt')).status).toBe(201)
        expect(addedVariants(shop.fake.requests)).toEqual([2])
      })

      it('a store whose inclusion selections are all inactive shows no products', async () => {
        const eu = shopper(shop, 'de-DE')

        expect(await eu.listing()).toEqual([])
        expect((await eu.product('shirt')).status).toBe(404)
        expect((await eu.addToCart('shirt')).status).toBe(400)
      })
    })

    describe('inactive exclusion selections', () => {
      let shop: Shop
      beforeAll(async () => {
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
      afterAll(() => endShop(shop))

      it('leave the whole catalog', async () => {
        expect(await shopper(shop, 'en-US').listing()).toEqual([
          'shirt',
          'pants',
          'shoe',
        ])
      })

      it('exclusion wins over inclusion when both are active', async () => {
        expect(await shopper(shop, 'de-DE').listing()).toEqual(['shirt'])
      })
    })
  }
)
