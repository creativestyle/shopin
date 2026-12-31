// The built BFF over a local fake commercetools project, and a shopper of it, for the route tests (`npm run test:routes`)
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
  type FakeCustomer,
  type FakeGroupDiscount,
  type FakeStore,
} from './fake-commercetools'

const REPO = resolve(__dirname, '../../../../../..')
const BFF = resolve(REPO, 'apps/bff')
const BFF_MAIN = resolve(BFF, 'dist/main.js')

/** What each category may be served by here: only this fake and the mock, search by commerce itself */
const SERVED_BY: Record<string, string[]> = {
  commerce: ['commercetools', 'mock'],
  auth: ['commercetools', 'mock'],
  search: [],
}

/** Why the routes cannot run on the shop config setup wrote, if they cannot; `signIn`: they sign a customer in */
function skipReason(signIn = false): string | undefined {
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
  if (other.length) {
    return `needs search from commerce and the mock elsewhere (configured: ${other.join(', ')})`
  }
  return signIn && ids('auth')[0] !== 'commercetools'
    ? `needs the commercetools sign-in (configured auth: ${ids('auth')[0] ?? 'none'})`
    : undefined
}

export const SKIP = skipReason()
/** `SKIP`, or else the missing sign-in: the mock's cannot serve commercetools commerce (its descriptor's `requires`) */
export const SIGN_IN_SKIP = SKIP ?? skipReason(true)

/** Logs the port the BFF listens on, which it does not log itself */
const PORT_PRELOAD = `data:text/javascript,${encodeURIComponent(
  `import { Server } from 'node:net'
const listen = Server.prototype.listen
Server.prototype.listen = function (...args) {
  this.once('listening', () => process.stdout.write('\\nBFF-PORT ' + this.address().port + '\\n'))
  return listen.apply(this, args)
}`
)}`

/** The built BFF over a fake project with these stores, customers and discount; its environment names no other vendor. */
export async function startShop(
  fakeStores: FakeStore[],
  customers: FakeCustomer[] = [],
  groupDiscount?: FakeGroupDiscount
) {
  const fake = await serveFakeCommercetools({
    ...assortmentWorld(...fakeStores),
    customers,
    groupDiscount,
  })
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

export type Shop = Awaited<ReturnType<typeof startShop>>

/** A shopper of `language` on `shop`, keeping its cookies */
export function shopper(shop: Shop, language: string) {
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
  const write = async (method: 'POST' | 'PUT', path: string, body: object) => {
    const { token } = (await json('/csrf/token')) as { token: string }
    return send(path, {
      method,
      headers: { 'X-CSRF-Token': token },
      body: JSON.stringify(body),
    })
  }
  const post = (path: string, body: object) => write('POST', path, body)
  const ids = (products: unknown) =>
    (products as { id: string }[]).map((p) => p.id)
  return {
    listing: async () =>
      ids((await json('/productCollection/slug/shirts/page')).productList),
    search: async () => {
      const found = await json('/productSearch?query=shirt')
      return { products: ids(found.products), suggestions: found.suggestions }
    },
    product: (slug: string) => send(`/product/slug/${slug}/page`),
    get: (path: string) => send(path),
    post,
    addToCart: (productId: string, variantId?: string, quantity = 1) =>
      post('/cart/items', { productId, variantId, quantity }),
    setQuantity: (lineItemId: string, quantity: number) =>
      write('PUT', '/cart/items', { lineItemId, quantity }),
  }
}

/** Stops the shop, failing on any call the fake could not answer */
export async function endShop(shop: Shop | undefined) {
  try {
    assert.deepEqual(shop?.fake.unmatched, [])
  } finally {
    await shop?.stop()
  }
}
