import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import type { ShopConfig } from '@core/integration-kit'
import { lackingScopes, shopScopes } from '@integrations/commercetools-core'
import { createShopClient, writeEnv } from './api-client'
import { caller, requestToken, type Credentials } from './commercetools'
import { switchOnIndexing, type Wait } from './indexing'
import { createMissing, inspect, lackingSettings } from './project'
import { readShop } from './shop'
import { forShop, loadSnapshot } from './snapshot'

/** Asks the person at the terminal; a secret answer is not shown. */
export type Ask = (question: string, secret: boolean) => Promise<string>

export type Deps = {
  shop: ShopConfig
  env: Readonly<Record<string, string | undefined>>
  /** The repo-root `.env`: the only file this command writes. */
  envFile: string
  fetch: typeof fetch
  /** Absent when nobody can type: no terminal, CI or --yes. */
  ask?: Ask
  log: (line: string) => void
  snapshotDir?: string
  wait?: Wait
}

/** Somebody can answer a prompt: a terminal, no `CI`, no `--yes`. */
export const canType = (
  isTTY: boolean | undefined,
  env: Deps['env'],
  argv: readonly string[]
): boolean => !!isTTY && !env.CI && !argv.includes('--yes')

/** What the writing client needs (commercetools scopes reference, docs.commercetools.com/api/scopes). */
export const WRITE_SCOPES = [
  'manage_channels',
  'manage_types',
  'manage_product_types',
  'manage_tax_categories',
  'manage_zones',
  'manage_shipping_methods',
  'manage_stores',
  // the indexing switch
  'manage_project_settings',
  // the check for categories and products the snapshot does not hold
  'view_categories',
  'view_products',
]

const ADMIN_ID = 'COMMERCETOOLS_ADMIN_CLIENT_ID'
const ADMIN_SECRET = 'COMMERCETOOLS_ADMIN_CLIENT_SECRET'

/** The admin API client, kept in memory only: asked for at the terminal, else read from the environment. */
async function adminClient({ ask, env, log }: Deps) {
  if (ask) {
    const clientId = await ask('Admin API client id (Enter to skip): ', false)
    return clientId
      ? { clientId, clientSecret: await ask('Admin API client secret: ', true) }
      : undefined
  }
  const [clientId, clientSecret] = [env[ADMIN_ID], env[ADMIN_SECRET]]
  if (clientId && clientSecret) {
    return { clientId, clientSecret }
  }
  log(
    `No admin API client (set ${ADMIN_ID} and ${ADMIN_SECRET}): the shop's API client is not created.`
  )
  return undefined
}

function required(env: Deps['env'], name: string): string {
  const value = env[name]
  if (!value) {
    throw new Error(`${name} is not set: give it in .env (see .env.example).`)
  }
  return value
}

/** Credentials go only to an https URL. */
function httpsUrl(env: Deps['env'], name: string): string {
  const value = required(env, name)
  if (!URL.canParse(value) || new URL(value).protocol !== 'https:') {
    throw new Error(
      `${name} must be an https URL, e.g. https://auth.europe-west1.gcp.commercetools.com.`
    )
  }
  return value.replace(/\/+$/, '')
}

async function run(deps: Deps, used: { admin: boolean }): Promise<void> {
  const { env, log } = deps
  const envFile = existsSync(deps.envFile)
    ? parseEnv(readFileSync(deps.envFile, 'utf8'))
    : {}
  if (ADMIN_ID in envFile || ADMIN_SECRET in envFile) {
    throw new Error(
      `Nothing was written: ${deps.envFile} holds ${ADMIN_ID} or ${ADMIN_SECRET}. Remove them: give the admin API client at the prompt, or in the shell or CI secret store.`
    )
  }
  const { storeKeys, outsideSignIn } = readShop(
    deps.shop,
    env.COMMERCETOOLS_STORE_KEYS
  )
  const snapshot = loadSnapshot(deps.snapshotDir)
  const shopPart = forShop(snapshot, storeKeys)
  const project = {
    projectKey: required(env, 'COMMERCETOOLS_PROJECT_KEY'),
    apiUrl: httpsUrl(env, 'COMMERCETOOLS_API_URL'),
    authUrl: httpsUrl(env, 'COMMERCETOOLS_AUTH_URL'),
    fetch: deps.fetch,
  }
  const admin = await adminClient(deps)
  used.admin = !!admin
  const shopClient: Credentials | undefined =
    env.COMMERCETOOLS_CLIENT_ID && env.COMMERCETOOLS_CLIENT_SECRET
      ? {
          clientId: env.COMMERCETOOLS_CLIENT_ID,
          clientSecret: env.COMMERCETOOLS_CLIENT_SECRET,
        }
      : undefined
  const writer = admin ?? shopClient
  if (!writer) {
    throw new Error(
      `No API client to write with: give an admin API client, or set COMMERCETOOLS_CLIENT_ID and COMMERCETOOLS_CLIENT_SECRET.`
    )
  }
  if (admin && shopClient) {
    log(
      `COMMERCETOOLS_CLIENT_ID is already set (${shopClient.clientId}): kept, no new API client is created.`
    )
  }
  const createClient = !!admin && !shopClient
  const token = await requestToken(project, writer)
  // manage_project does not cover API clients
  const apiClients = `manage_api_clients:${project.projectKey}`
  const granted = token.scope
    .split(' ')
    .flatMap((scope) => scope.split(':')[1] ?? [])
  if (granted.length && !granted.includes(project.projectKey)) {
    throw new Error(
      `Nothing was written: the API client ${writer.clientId} belongs to the project ${granted[0]}, not ${project.projectKey}. Fix: COMMERCETOOLS_PROJECT_KEY in .env.`
    )
  }
  const missing = [
    ...lackingScopes(token.scope, project.projectKey, WRITE_SCOPES),
    ...(createClient && !token.scope.split(' ').includes(apiClients)
      ? ['manage_api_clients']
      : []),
  ]
  if (missing.length) {
    throw new Error(
      `Nothing was written: the API client ${writer.clientId} lacks ${missing.join(', ')}. Fix: run with an admin API client, or a temporary one that has them (Merchant Center, Settings > Developer settings); do not add them to the shop's own API client.`
    )
  }
  const call = caller(project, token.accessToken)
  const { present, foreign } = await inspect(call, snapshot)
  if (foreign.length) {
    throw new Error(
      `Nothing was written: the project holds what this command did not create:\n  ${foreign.join('\n  ')}\nStart from an empty commercetools project.`
    )
  }
  const lacking = await lackingSettings(call, shopPart)
  if (lacking.length) {
    throw new Error(
      `Nothing was written: the project settings lack ${lacking.join(', ')}, which the stores and shipping rates use. Fix: add them in the Merchant Center (Settings > Project settings).`
    )
  }
  const report = await createMissing(call, shopPart, present)
  for (const { kind, created, kept } of report) {
    log(`${kind}: ${created} created, ${kept} already there`)
  }
  if (createClient) {
    const client = await createShopClient(
      call,
      project.projectKey,
      shopScopes(outsideSignIn)
    )
    try {
      writeEnv(deps.envFile, client)
    } catch (error) {
      throw new Error(
        `Created the API client ${client.clientId}, but could not write ${deps.envFile} (${(error as Error).message}). Delete that client in the Merchant Center (Settings > Developer settings) and run again.`
      )
    }
    log(
      `Created the shop's API client ${client.clientId}; its id and secret are in ${deps.envFile}.`
    )
  }
  // before indexing, which can stop the run: a rerun creates nothing and would not say it
  if (createClient || report.some(({ created }) => created)) {
    // the BFF reads the API client and the product types once, at start
    log('Restart a running BFF (npm run dev) to use what was set up.')
  }
  await switchOnIndexing(call, log, deps.wait)
}

/** Sets up the project for the shop config; 0 when done, 1 when it stopped (the reason is logged). */
export async function bootstrap(deps: Deps): Promise<number> {
  const used = { admin: false }
  try {
    await run(deps, used)
    return 0
  } catch (error) {
    deps.log((error as Error).message)
    return 1
  } finally {
    // also after a failure: the admin client must not outlive the run
    if (used.admin) {
      deps.log(
        'Now delete the admin API client: in the Merchant Center go to Settings > Developer settings, select it, click the delete icon and confirm.'
      )
    }
  }
}
