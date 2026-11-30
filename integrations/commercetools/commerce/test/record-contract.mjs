/**
 * Records the commerce contract suite against a real commercetools project, for the replay
 * (replay-contract.mjs, `npm run replay:contract`). Run by hand, never in CI: `npm run record:contract` (reads the repository's
 * .env; the package must be built). It creates carts, customers and orders in that project (e-mails
 * `contract-…@example.com`). `CONTRACT_CATEGORY=<slug>` adds the category case.
 *
 * It runs the way the shop runs by default: shoppers act with their own commercetools tokens (`me()`), customer linking
 * off, so the API client needs no project scopes. `CONTRACT_LINK_CUSTOMERS=1` records the other mode
 * (COMMERCETOOLS_LINK_CUSTOMERS=1: customers of another identity provider served through the project API), which adds
 * the customer-linking, order and sign-in cases and needs an API client with the project scopes (PROJECT_SCOPES in
 * src/parts/commerce.ts). The recording keeps the mode, so the replay runs the same one.
 *
 * Before anything is recorded, the port's start-up check runs as the BFF runs it at boot (the API client and project
 * key, the project scopes when linking is on, every configured store): when it fails, the recorder stops with its
 * message and writes nothing.
 *
 * Written to test/recorded/commerce-contract.json, per case: whether it passed, and the responses its requests got.
 * The project's hosts and key become RECORDED's, access and refresh tokens become placeholders, and every `clientId`
 * (who created a resource) is dropped: the file holds no credential and names no project.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import testing from '@core/integration-kit/testing'
import descriptor from '../dist/shopin.js'
import {
  contractCases,
  RECORDED,
  RECORDING,
  storeKeysFrom,
} from './contract-run.mjs'
import { recordingProblems } from './recording-guard.mjs'

const env = (name) => {
  const value = process.env[name]?.trim()
  if (!value) {
    throw new Error(`${name} is not set (the repository's .env)`)
  }
  return value
}
const real = {
  clientId: env('COMMERCETOOLS_CLIENT_ID'),
  clientSecret: env('COMMERCETOOLS_CLIENT_SECRET'),
  projectKey: env('COMMERCETOOLS_PROJECT_KEY'),
  apiUrl: env('COMMERCETOOLS_API_URL').replace(/\/+$/, ''),
  authUrl: env('COMMERCETOOLS_AUTH_URL').replace(/\/+$/, ''),
  // the shop's default (shopper tokens); the project-API mode only on request
  linkCustomers: process.env.CONTRACT_LINK_CUSTOMERS?.trim() === '1' ? '1' : '',
}
const linking = real.linkCustomers === '1'
// the project's own stores (COMMERCETOOLS_STORE_KEYS), else the demo's; kept in the recording for the replay
const storeKeys = storeKeysFrom(process.env.COMMERCETOOLS_STORE_KEYS)

/** The recorded form of a text: the project's hosts and key replaced. */
const scrub = (text) =>
  text
    .split(real.apiUrl)
    .join(RECORDED.apiUrl)
    .split(real.authUrl)
    .join(RECORDED.authUrl)
    .split(real.projectKey)
    .join(RECORDED.projectKey)
const scrubBody = (body) =>
  JSON.parse(
    scrub(
      JSON.stringify(body, (key, value) =>
        key === 'clientId'
          ? undefined
          : key === 'access_token' || key === 'refresh_token'
            ? `recorded-${key}`
            : value
      )
    )
  )

const realFetch = globalThis.fetch
let responses = {}
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  const method = (
    init?.method ?? (input instanceof Request ? input.method : 'GET')
  ).toUpperCase()
  const response = await realFetch(input, init)
  const text = await response.clone().text()
  let body
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  const key = `${method} ${scrub(url)}`
  const list = (responses[key] ??= [])
  list.push({ status: response.status, body: scrubBody(body) })
  return response
}

// before recording: the start-up check the BFF runs at boot (its probe), then a product of the project, found through
// the port
const recording = globalThis.fetch
globalThis.fetch = realFetch
const definition = descriptor.commercetools({ storeKeys }).ports.commerce()
const finder = await testing.buildPort(definition, {
  storefrontUrl: 'https://shop.test',
  options: real,
  locales: Object.keys(storeKeys),
})
try {
  await definition.probe(finder, real)
} catch (error) {
  console.error(
    `The start-up check failed, nothing was recorded:\n  ${error?.message ?? error}`
  )
  process.exit(1)
}
const slug = (
  await finder.productSearchService.searchProducts({ query: '', limit: 1 })
).products[0]?.slug
if (!slug) {
  throw new Error('the project has no product to put in a cart')
}
globalThis.fetch = recording
const category = process.env.CONTRACT_CATEGORY?.trim()
// customers and orders are served through the project API (customer linking): only in that mode
const data = {
  product: { slug },
  ...(category ? { category: { slug: category } } : {}),
  cart: true,
  ...(linking ? { customers: true, orders: true } : {}),
}

const cases = {}
for (const c of contractCases(real, data, storeKeys)) {
  responses = {}
  let outcome = 'passed'
  try {
    await c.run({ skip: (reason) => (outcome = `skipped: ${reason}`) })
  } catch (error) {
    outcome = `failed: ${error?.message ?? error}`
  }
  cases[c.name] = { outcome, responses: outcome === 'passed' ? responses : {} }
  console.log(`${outcome.split(':')[0]}  ${c.name}`)
}

const text =
  JSON.stringify(
    {
      recordedAt: new Date().toISOString().slice(0, 10),
      linkCustomers: real.linkCustomers,
      storeKeys,
      data,
      cases,
    },
    null,
    2
  ) + '\n'

// the recording is committed and public: refuse to write anything the guard does not allow (the project's own
// values from .env included: the scrubbing above must have replaced them all)
const hostOf = (url) => new URL(url).host
const problems = recordingProblems(text, [
  real.clientId,
  real.clientSecret,
  real.projectKey,
  real.apiUrl,
  real.authUrl,
  hostOf(real.apiUrl),
  hostOf(real.authUrl),
])
if (problems.length) {
  console.error(
    `Nothing was written: the recording would not be safe to commit:\n  - ${problems.join('\n  - ')}`
  )
  process.exit(1)
}

mkdirSync(new URL('.', RECORDING), { recursive: true })
writeFileSync(RECORDING, text)
console.log(
  `written: ${RECORDING.pathname} (local only, git-ignored; check it with npm run replay:contract)`
)
