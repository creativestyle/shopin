import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { assortmentPlatform, type FakeStore } from './fake-assortment-platform'

export const FAKE_PROJECT = 'fake-project'

/** One request the fake answered: method and path with its query */
export interface FakeRequest {
  method: string
  path: string
  body?: unknown
}

/** The fake project over HTTP, on one origin for both the auth and the API host. */
export async function startFakeCommercetools(stores: FakeStore[]) {
  const platform = assortmentPlatform(stores)
  const requests: FakeRequest[] = []
  /** Calls the fake does not know: answered 501, so they never read as a missing resource */
  const unmatched: FakeRequest[] = []
  const carts = new Map<string, { version: number; currency: string }>()
  const cart = (id: string) => {
    const { version, currency } = carts.get(id)!
    return {
      id,
      version,
      lineItems: [],
      totalPrice: { centAmount: 0, currencyCode: currency },
    }
  }

  type Answer = { status: number; body?: unknown }
  const notFound: Answer = {
    status: 404,
    body: { statusCode: 404, errors: [{ code: 'ResourceNotFound' }] },
  }
  const ok = (body: unknown): Answer =>
    body === undefined ? notFound : { status: 200, body }
  const token = (access: string): Answer =>
    ok({
      access_token: access,
      refresh_token: `${access}-refresh`,
      expires_in: 3600,
      token_type: 'Bearer',
      scope: `manage_project:${FAKE_PROJECT}`,
    })

  function route(method: string, url: URL, body: unknown): Answer {
    const path = url.pathname
    const query = (name: string) => url.searchParams.get(name) ?? ''
    const api = `/${FAKE_PROJECT}`
    if (method === 'POST' && path === '/oauth/token') {
      return token('server-token')
    }
    if (
      method === 'POST' &&
      path === `/oauth/${FAKE_PROJECT}/anonymous/token`
    ) {
      return token(`anonymous-${requests.length}`)
    }
    let match = /^\/stores\/key=([^/]+)$/.exec(path.slice(api.length))
    if (method === 'GET' && match) {
      return ok(platform.store(decodeURIComponent(match[1]!)))
    }
    if (method === 'POST' && path === `${api}/products/search`) {
      return ok(platform.search(body as never))
    }
    if (method === 'GET' && path === `${api}/product-projections`) {
      return ok(platform.projections(query('where')))
    }
    match = /^\/product-projections\/([^/]+)$/.exec(path.slice(api.length))
    if (method === 'GET' && match) {
      return ok(platform.projection(decodeURIComponent(match[1]!)))
    }
    match = /^\/in-store\/key=([^/]+)\/product-projections\/([^/]+)$/.exec(
      path.slice(api.length)
    )
    if (method === 'HEAD' && match) {
      return platform.offeredIn(
        decodeURIComponent(match[1]!),
        decodeURIComponent(match[2]!)
      )
        ? { status: 200 }
        : { status: 404 }
    }
    match = /^\/in-store\/key=([^/]+)\/product-selection-assignments$/.exec(
      path.slice(api.length)
    )
    if (method === 'GET' && match) {
      return ok(
        platform.assignments(decodeURIComponent(match[1]!), query('where'))
      )
    }
    if (method === 'GET' && path === `${api}/categories`) {
      return ok(platform.categories())
    }
    if (method === 'GET' && path === `${api}/product-types`) {
      return ok({ results: [] })
    }
    if (method === 'POST' && path === `${api}/me/carts`) {
      const id = `cart-${carts.size + 1}`
      carts.set(id, {
        version: 1,
        currency: (body as { currency: string }).currency,
      })
      return { status: 201, body: cart(id) }
    }
    match = /^\/me\/carts\/([^/]+)$/.exec(path.slice(api.length))
    if (match && carts.has(match[1]!)) {
      if (method === 'POST') {
        carts.get(match[1]!)!.version += 1
      }
      return ok(cart(match[1]!))
    }
    return { status: 501, body: { message: `${method} ${path}` } }
  }

  const server = http.createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => (raw += chunk))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://fake')
      const json = /json/.test(req.headers['content-type'] ?? '')
      const body = json && raw ? (JSON.parse(raw) as unknown) : undefined
      requests.push({
        method: req.method ?? '',
        path: `${url.pathname}${url.search}`,
        body,
      })
      let answer: Answer
      try {
        answer = route(req.method ?? '', url, body)
      } catch (error) {
        answer = { status: 500, body: { message: String(error) } }
      }
      if (answer.status >= 500) {
        unmatched.push(requests.at(-1)!)
      }
      res.writeHead(answer.status, { 'Content-Type': 'application/json' })
      res.end(answer.body === undefined ? '' : JSON.stringify(answer.body))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    unmatched,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
