// Records a test's project API answers from a real project, or serves them back; tokens are never recorded.
type FetchArgs = Parameters<typeof fetch>

export interface RecordedAnswer {
  status: number
  body: unknown
}

/** What a recording holds: what the test looked for, and the API's answer per request. */
export interface Recording<Subject> {
  subject: Subject
  answers: Record<string, RecordedAnswer>
}

const urlOf = (input: FetchArgs[0]): string =>
  typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url

/** A request as a key: method, path below `apiBase` (the API URL with the project key) and body. */
function requestKey(apiBase: string, [input, init]: FetchArgs): string {
  const body = typeof init?.body === 'string' ? init.body : ''
  return `${init?.method ?? 'GET'} ${urlOf(input).slice(apiBase.length)} ${body}`
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

/** Passes every request on and records the API's answers; `restore` puts fetch back. */
export function recordFetch(apiBase: string): {
  answers: Record<string, RecordedAnswer>
  restore: () => void
} {
  const real = globalThis.fetch
  const answers: Record<string, RecordedAnswer> = {}
  globalThis.fetch = async (...args: FetchArgs) => {
    const response = await real(...args)
    if (urlOf(args[0]).startsWith(apiBase)) {
      answers[requestKey(apiBase, args)] = {
        status: response.status,
        body: await response.clone().json(),
      }
    }
    return response
  }
  return { answers, restore: () => (globalThis.fetch = real) }
}

/** Answers token requests with a dummy token and API requests from `answers`; `restore` puts fetch back. */
export function replayFetch(
  apiBase: string,
  answers: Record<string, RecordedAnswer>
): () => void {
  const real = globalThis.fetch
  globalThis.fetch = async (...args: FetchArgs) => {
    if (!urlOf(args[0]).startsWith(apiBase)) {
      return json(200, {
        access_token: 'recorded',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: '',
      })
    }
    const key = requestKey(apiBase, args)
    const answer = answers[key]
    if (!answer) {
      throw new Error(`No recorded answer for "${key}": record again`)
    }
    return json(answer.status, answer.body)
  }
  return () => (globalThis.fetch = real)
}
