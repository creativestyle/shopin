/** Where the project is and how to reach it: the repo-root `.env`'s COMMERCETOOLS_* values. */
export type Project = {
  projectKey: string
  apiUrl: string
  authUrl: string
  fetch: typeof fetch
}

export type Credentials = { clientId: string; clientSecret: string }

/** A fetch whose failure to connect names the setting that holds the host. */
const reach = (
  project: Project,
  setting: 'AUTH' | 'API',
  url: string,
  init: Parameters<typeof fetch>[1]
) =>
  project.fetch(url, init).catch((error: Error) => {
    throw new Error(
      `Could not reach ${new URL(url).origin} (${error.message}): check COMMERCETOOLS_${setting}_URL in .env.`
    )
  })

/** A client-credentials token and the scopes commercetools granted it. */
export async function requestToken(
  project: Project,
  { clientId, clientSecret }: Credentials
): Promise<{ accessToken: string; scope: string }> {
  const response = await reach(
    project,
    'AUTH',
    `${project.authUrl}/oauth/token`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(10_000),
    }
  )
  if (!response.ok) {
    throw new Error(
      `commercetools refused the API client ${clientId} (token request answered ${response.status}).`
    )
  }
  const { access_token: accessToken, scope = '' } = (await response.json()) as {
    access_token: string
    scope?: string
  }
  return { accessToken, scope }
}

/** One call to the project's HTTP API (`path` after the project key); a non-2xx answer throws with commercetools' answer verbatim. */
export type Call = <T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown
) => Promise<T>

export const caller =
  (project: Project, accessToken: string): Call =>
  async <T>(method: 'GET' | 'POST', path: string, body?: unknown) => {
    const response = await reach(
      project,
      'API',
      `${project.apiUrl}/${project.projectKey}${path}`,
      {
        method,
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      }
    )
    if (!response.ok) {
      throw new Error(
        `${method} ${path} answered ${response.status}: ${await response.text()}`
      )
    }
    return (await response.json()) as T
  }
