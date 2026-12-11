import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'

/**
 * Records the commerce catalog contract's calls against a real commercetools project, and replays them. The token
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
  /** COMMERCETOOLS_STORE_KEYS of the recorded run: replay asks for the same stores */
  storeKeys: string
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

/** The catalog, product-tailoring and store-config (the store, the project) reads the contract makes, by method: no
 * write, cart or customer is ever recorded. The one POST is the product search */
const RECORDED: Record<string, RegExp | undefined> = {
  GET: /^(\/(product-projections|categories|product-types|stores\/[^/?]+|in-store\/key=[^/?]+\/(product-tailoring|product-selection-assignments)))?(\?|$)/,
  // the product page's check that the store offers the product
  HEAD: /^\/in-store\/key=[^/?]+\/product-projections\/[^/?]+(\?|$)/,
  POST: /^\/products\/search(\?|$)/,
}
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
    if (!isTokenRequest(url) && !RECORDED[method]?.test(path)) {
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

/** Answers from `unused`, taking each exchange out as it is replayed; a call not in it throws and joins `missed` */
export function replayFetch(
  unused: Exchange[],
  missed: string[] = []
): typeof fetch {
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
      missed.push(`${method} ${path}`)
      throw new Error(`not in the recording: ${method} ${path}`)
    }
    const [exchange] = unused.splice(index, 1)
    const { response, status } = exchange!
    return response === undefined
      ? new Response(null, { status })
      : Response.json(response, { status })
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
/** Compared word by word (camelCase, capital runs, `_`, `-`), one trailing `s` removed: `bearerToken`, `APISecret` and `tokens` hold a credential word, `suggestTokenizer` none */
const SECRET_WORDS = new Set(['token', 'secret', 'password', 'authorization'])
const isSecretKey = (key: string) => {
  const words = key
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[\s_-]+/)
  return (
    words.some((word) => SECRET_WORDS.has(word.replace(/s$/, ''))) ||
    words.join('').includes('apikey')
  )
}
/** The domain is host characters only, so a path after it (`…/avatar.png`) is not taken for its last label */
const EMAIL = /[^\s@"]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.([a-z0-9-]+)/gi
/** `shirt@2x.png` is an image name: none of these is a top-level domain */
const ASSET = /^(png|jpe?g|gif|webp|avif|svg|ico)$/i
const hasEmail = (text: string) =>
  [...text.matchAll(EMAIL)].some(([, last]) => !ASSET.test(last!))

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
    return isSecret || hasEmail(value) || hasEmail(decoded(value)) ? [path] : []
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
        (PERSONAL_KEYS.has(key.toLowerCase()) || isSecretKey(key))
      ) {
        return [at]
      }
      return findSensitive(item, secrets, at)
    })
  }
  return []
}

/**
 * Writes the recording, or throws and writes nothing: when the contract run failed (the last recording is kept), or
 * naming every sensitive place.
 */
export function writeRecording(
  file: string,
  recording: Recording,
  secrets: string[],
  exitCode = 0
): void {
  if (exitCode !== 0) {
    throw new Error(
      `The contract run failed (exit code ${exitCode}): the last recording is kept`
    )
  }
  const found = findSensitive(recording, secrets)
  if (found.length > 0) {
    throw new Error(
      `Recording refused, nothing written: credentials or personal data at\n  ${found.join('\n  ')}`
    )
  }
  // data of a real project: readable by its owner only
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  // whole or not at all: an earlier recording is replaced only by a complete one
  const temporary = `${file}.tmp`
  rmSync(temporary, { force: true }) // a crashed run's, with whatever mode it had
  writeFileSync(temporary, `${JSON.stringify(recording, null, 2)}\n`, {
    mode: 0o600,
  })
  renameSync(temporary, file)
}

/** Record mode: `fetch` records the real project's reads; `save` writes them with the run's store keys */
export function recordBackend(
  file: string,
  env: Record<string, string | undefined>,
  realFetch: typeof fetch
) {
  const exchanges: Exchange[] = []
  const secrets = [
    env.COMMERCETOOLS_CLIENT_ID ?? '',
    env.COMMERCETOOLS_CLIENT_SECRET ?? '',
  ]
  const storeKeys = env.COMMERCETOOLS_STORE_KEYS ?? ''
  return {
    fetch: recordingFetch(realFetch, exchanges),
    // only a run that passed whole replaces the last recording: a failed case, hook or cancelled suite exits non-zero
    save: (exitCode: number) =>
      writeRecording(file, { storeKeys, exchanges }, secrets, exitCode),
  }
}

/** Replay mode: `fetch` answers from the recording, `env` is `fakeEnv` under the recorded store keys, `unused` what
 * was recorded and not yet asked for, `missed` what was asked for and not recorded */
export function replayBackend(file: string, fakeEnv: Record<string, string>) {
  if (!existsSync(file)) {
    throw new Error(
      `No recording at ${file}: run npm run contract:record -w @integrations/commercetools-commerce first`
    )
  }
  const recording = JSON.parse(readFileSync(file, 'utf8')) as Recording
  const unused = [...recording.exchanges]
  const missed: string[] = []
  return {
    fetch: replayFetch(unused, missed),
    env: { ...fakeEnv, COMMERCETOOLS_STORE_KEYS: recording.storeKeys },
    unused,
    missed,
  }
}
