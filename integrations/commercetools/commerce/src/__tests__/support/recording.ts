import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Records the commerce port contract's calls against a real commercetools project, and replays them. The token
 * exchange and all headers are never kept; a recording that holds a credential or personal data is refused whole.
 */
export interface Exchange {
  method: string
  /** path after the project key, and query */
  url: string
  body?: unknown
  status: number
  response: unknown
}

export interface Recording {
  fixture: { productSlug: string; collectionSlug: string }
  exchanges: Exchange[]
}

const isTokenRequest = (url: URL) => url.pathname.endsWith('/oauth/token')
const FAKE_TOKEN = {
  access_token: 'replayed-token',
  token_type: 'Bearer',
  expires_in: 3600,
  scope: '',
}

async function read(...[input, init]: Parameters<typeof fetch>) {
  const request = new Request(input, init)
  const url = new URL(request.url)
  // the token request's form body (the client's credentials) is never read
  const text = isTokenRequest(url) ? '' : await request.text()
  return {
    url,
    method: request.method,
    // without the project key, so a recording replays under any key
    path: url.pathname.replace(/^\/[^/]+/, '') + url.search,
    body: text ? (JSON.parse(text) as unknown) : undefined,
  }
}

/** The catalog reads the contract makes: nothing else (a cart, a customer) is ever recorded */
const RECORDED =
  /^\/(product-projections|categories|product-types|products\/search)(\?|$)/
/** Who created or changed a resource (staff, API clients, customers): never needed, never kept */
const AUDIT_KEYS = new Set(['createdBy', 'lastModifiedBy'])
const withoutAudit = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(withoutAudit)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([key]) => !AUDIT_KEYS.has(key))
            .map(([key, item]) => [key, withoutAudit(item)])
        )
      : value

export function recordingFetch(
  realFetch: typeof fetch,
  exchanges: Exchange[]
): typeof fetch {
  return async (input, init) => {
    const { url, method, path, body } = await read(input, init)
    if (!isTokenRequest(url) && !RECORDED.test(path)) {
      throw new Error(`not recorded: ${method} ${path} is not a catalog read`)
    }
    const response = await realFetch(input, init)
    if (!isTokenRequest(url)) {
      const text = await response.clone().text()
      exchanges.push({
        method,
        url: path,
        body,
        status: response.status,
        response: text ? withoutAudit(JSON.parse(text)) : undefined,
      })
    }
    return response
  }
}

/** Answers from `unused`, taking each exchange out as it is replayed: what is left was recorded but not asked for */
export function replayFetch(unused: Exchange[]): typeof fetch {
  return async (input, init) => {
    const { url, method, path, body } = await read(input, init)
    if (isTokenRequest(url)) {
      return Response.json(FAKE_TOKEN)
    }
    const index = unused.findIndex(
      (e) =>
        e.method === method &&
        e.url === path &&
        JSON.stringify(e.body) === JSON.stringify(body)
    )
    if (index < 0) {
      throw new Error(`not in the recording: ${method} ${path}`)
    }
    const [exchange] = unused.splice(index, 1)
    return Response.json(exchange!.response, { status: exchange!.status })
  }
}

const PERSONAL_KEYS = new Set(
  [
    'firstName',
    'lastName',
    'email',
    'customerEmail',
    'phone',
    'mobile',
    'streetName',
    'streetNumber',
    'postalCode',
    'dateOfBirth',
    'company',
    'anonymousId',
    'customerId',
  ].map((key) => key.toLowerCase())
)
const SECRET_KEY = /token|secret|password|authorization/i
const EMAIL = /[^\s@"]+@[^\s@"]+\.[^\s@"]+/

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** Where a value holds a credential or personal data, as JSON paths; empty when the value is clean. */
export function findSensitive(
  value: unknown,
  secrets: string[],
  path = '$'
): string[] {
  if (typeof value === 'string') {
    const isSecret = secrets.some((s) => s && value.includes(s))
    return isSecret || EMAIL.test(value) || EMAIL.test(decoded(value))
      ? [path]
      : []
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, i) =>
      findSensitive(item, secrets, `${path}[${i}]`)
    )
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => {
      const at = `${path}.${key}`
      const filled = item !== null && item !== undefined && item !== ''
      if (
        filled &&
        (PERSONAL_KEYS.has(key.toLowerCase()) || SECRET_KEY.test(key))
      ) {
        return [at]
      }
      return findSensitive(item, secrets, at)
    })
  }
  return []
}

/** Writes the recording, or throws naming every sensitive place and writes nothing. */
export function writeRecording(
  file: string,
  recording: Recording,
  secrets: string[]
): void {
  const found = findSensitive(recording, secrets)
  if (found.length > 0) {
    throw new Error(
      `Recording refused, nothing written: credentials or personal data at\n  ${found.join('\n  ')}`
    )
  }
  // data of a real project: readable by its owner only
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, `${JSON.stringify(recording, null, 2)}\n`)
  chmodSync(file, 0o600) // also when an earlier recording is overwritten
}
