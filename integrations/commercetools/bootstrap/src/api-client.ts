import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { ApiClient } from '@commercetools/platform-sdk'
import type { Need } from '@integrations/commercetools-core'
import type { Call, Credentials } from './commercetools'

/** The name the shop's API client gets in the Merchant Center. */
export const CLIENT_NAME = 'shopin-storefront'

/** A new API client with exactly the given scopes (of a choice, the first); commercetools shows its secret once. */
export async function createShopClient(
  call: Call,
  projectKey: string,
  needs: readonly Need[]
): Promise<Credentials> {
  const scope = needs
    .map((need) => `${[need].flat()[0]}:${projectKey}`)
    .join(' ')
  const client = await call<ApiClient>('POST', '/api-clients', {
    name: CLIENT_NAME,
    scope,
  }).catch((error: Error) => {
    throw new Error(
      `Creating the API client failed (${error.message}). It may exist anyway: delete any ${CLIENT_NAME} in the Merchant Center (Settings > Developer settings) before running again.`
    )
  })
  if (!client.secret) {
    throw new Error(
      `commercetools created the API client ${client.id} but sent no secret. Delete it in the Merchant Center (Settings > Developer settings) and run again.`
    )
  }
  return { clientId: client.id, clientSecret: client.secret }
}

/**
 * Writes the shop's API client to the env file: its COMMERCETOOLS_CLIENT_ID and COMMERCETOOLS_CLIENT_SECRET lines
 * are replaced or added, every other line is kept. It takes only these two values: no other credential reaches a
 * file.
 */
export function writeEnv(
  file: string,
  { clientId, clientSecret }: Credentials
) {
  const kept = (existsSync(file) ? readFileSync(file, 'utf8') : '')
    .split('\n')
    .filter((line) => !/^COMMERCETOOLS_CLIENT_(ID|SECRET)=/.test(line))
    .join('\n')
    .replace(/\n*$/, '\n')
  if (existsSync(file)) {
    // owner only, before the secret is in it (`mode` below applies only to a new file)
    chmodSync(file, 0o600)
  }
  writeFileSync(
    file,
    `${kept.trim() ? kept : ''}COMMERCETOOLS_CLIENT_ID=${clientId}\nCOMMERCETOOLS_CLIENT_SECRET=${clientSecret}\n`,
    { mode: 0o600 }
  )
}
