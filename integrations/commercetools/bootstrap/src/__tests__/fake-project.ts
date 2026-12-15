/**
 * A commercetools project in memory, answering the bootstrap's calls the way the HTTP API does (shapes from the
 * commercetools API reference: token, paged query, create, project read and update, API client create). Every request
 * is recorded; one the bootstrap should never send fails the test.
 */
export const AUTH = 'https://auth.test'
export const API = 'https://api.test'
export const KEY = 'shop-test'

type Resource = { id: string; key?: string; version: number } & Record<
  string,
  unknown
>

export type Request = { method: string; path: string; body?: unknown }

export function fakeProject({
  clients = {},
  resources = {},
  indexing = 'Deactivated',
  pollsUntilActivated = 1,
  failCreate,
  languages = ['en-US', 'de-DE'],
  countries = ['US', 'DE'],
  currencies = ['USD', 'EUR'],
  apiClient = 'ok',
  afterSwitch = 'Indexing',
}: {
  /** client id → secret and granted scope names (without the project key) */
  clients?: Record<string, { secret: string; scopes: string[] }>
  resources?: Record<string, { key?: string; id?: string }[]>
  indexing?: string
  /** project reads after the switch (or, when already indexing, after the run's first read: the settings check)
   * before the status reads `Activated`; Infinity: never */
  pollsUntilActivated?: number
  /** `<kind>/<key>` whose create answers 502 with an HTML page, as a gateway does */
  failCreate?: string
  languages?: readonly string[]
  countries?: readonly string[]
  currencies?: readonly string[]
  /** how `POST /api-clients` answers: created with a secret, 502, or created without a secret */
  apiClient?: 'ok' | 'fail' | 'no-secret'
  /** the status the indexing switch leads to */
  afterSwitch?: string
}) {
  let ids = 0
  const store: Record<string, Resource[]> = Object.fromEntries(
    Object.entries(resources).map(([path, list]) => [
      path,
      list.map((r) => ({ id: `id-${++ids}`, version: 3, ...r })),
    ])
  )
  const project = {
    version: 1,
    status: indexing,
    readsLeft: indexing === 'Indexing' ? pollsUntilActivated + 1 : 0,
  }
  const requests: Request[] = []
  /** access token → its scope names */
  const tokens = new Map<string, string[]>()

  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status })

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    const method = init?.method ?? 'GET'
    if (url.origin === AUTH && url.pathname === '/oauth/token') {
      const [id, secret] = Buffer.from(
        String(new Headers(init?.headers).get('Authorization')).slice(6),
        'base64'
      )
        .toString()
        .split(':')
      const client = clients[id!]
      if (client?.secret !== secret) {
        return answer(401, { error: 'invalid_client' })
      }
      tokens.set(`token-${id}`, client.scopes)
      return answer(200, {
        access_token: `token-${id}`,
        scope: client.scopes.map((s) => `${s}:${KEY}`).join(' '),
      })
    }
    const path = url.pathname.replace(`/${KEY}`, '')
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    requests.push({
      method,
      path: path || '/',
      body,
    })
    const bearer = String(new Headers(init?.headers).get('Authorization'))
    const scopes = tokens.get(bearer.slice(7))
    if (url.origin !== API || !scopes) {
      throw new Error(`unexpected request ${method} ${url}`)
    }
    // the resource's scope: manage_<name> for a write, view_ or manage_ for a read; manage_project grants all but
    // API clients
    const name =
      path === '' ? 'project_settings' : path.slice(1).replace(/-/g, '_')
    const allowed =
      (name !== 'api_clients' && scopes.includes('manage_project')) ||
      scopes.includes(`manage_${name}`) ||
      (method === 'GET' && scopes.includes(`view_${name}`))
    if (!allowed) {
      return answer(403, {
        statusCode: 403,
        message: `Insufficient scope. One of the following scopes is missing: manage_${name}`,
        errors: [{ code: 'insufficient_scope' }],
      })
    }
    if (path === '' && method === 'GET') {
      if (project.status === 'Indexing' && --project.readsLeft <= 0) {
        project.status = 'Activated'
      }
      return answer(200, {
        key: KEY,
        version: project.version,
        languages,
        countries,
        currencies,
        searchIndexing: { productsSearch: { status: project.status } },
      })
    }
    if (path === '' && method === 'POST') {
      project.version++
      project.status = afterSwitch
      project.readsLeft = pollsUntilActivated
      return answer(200, { key: KEY, version: project.version })
    }
    if (path === '/api-clients' && method === 'POST') {
      const id = `client-${++ids}`
      if (apiClient === 'fail') {
        return new Response('<html>Bad Gateway</html>', { status: 502 })
      }
      return answer(201, {
        id,
        ...body,
        ...(apiClient === 'ok' && { secret: `secret-of-${id}` }),
      })
    }
    const kind = path.slice(1)
    const list = (store[kind] ??= [])
    if (method === 'GET') {
      const limit = Number(url.searchParams.get('limit'))
      return answer(200, {
        results: list.slice(0, limit),
        total: list.length,
      })
    }
    if (method === 'POST') {
      if (failCreate === `${kind}/${body.key}`) {
        return new Response('<html>Bad Gateway</html>', { status: 502 })
      }
      if (list.some((r) => r.key === body.key)) {
        return answer(400, { message: `duplicate key ${body.key}` })
      }
      const created = { ...body, id: `id-${++ids}`, version: 1 }
      list.push(created)
      return answer(201, created)
    }
    throw new Error(`unexpected request ${method} ${url}`)
  }

  return {
    fetch,
    requests,
    /** Writes only: every request but a read */
    writes: () => requests.filter((r) => r.method !== 'GET'),
    resources: store,
  }
}
