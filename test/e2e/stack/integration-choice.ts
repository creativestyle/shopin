/**
 * Which integration serves each category in a run.
 *
 * The BFF serves what the shop config names (`config/shop/shopin.config.ts`; `npm run use <category> <id>`
 * changes it). Where the demo's provider switch is on (`npm run use demo`), a run can pick a provider per
 * category: `npm run e2e -- commerce=commercetools search=algolia` (or the E2E_COMMERCE / E2E_SEARCH / E2E_CMS
 * env vars) sends the choice as the switch's cookie (`shopin-<category>`) and header (`X-<Category>-Provider`).
 * What actually served each category comes from the BFF: `GET /bff/capabilities`; a choice it does not serve
 * fails the run.
 */

import {
  CapabilitiesResponseSchema,
  type CapabilitiesResponse,
} from '@core/contracts/capabilities/capabilities'

const CATEGORIES = ['commerce', 'search', 'cms'] as const
export type Category = (typeof CATEGORIES)[number]
export type IntegrationChoices = Partial<Record<Category, string>>

/** Set by global setup from `/bff/capabilities`, inherited by the workers: the provider serving commerce. */
const SERVED_COMMERCE_ENV = 'E2E_SERVED_COMMERCE'

const envName = (category: Category) => `E2E_${category.toUpperCase()}`

/** The env choice for a category, lowercased like the command-line choices. */
const envChoice = (env: NodeJS.ProcessEnv, category: Category) =>
  env[envName(category)]?.toLowerCase()

/** Reads `category=integration` pairs; anything else is left for Playwright. */
export function splitIntegrationArgs(args: string[]) {
  const choices: IntegrationChoices = {}
  const rest: string[] = []
  for (const arg of args) {
    const [key, value] = arg.split('=')
    if (value && (CATEGORIES as readonly string[]).includes(key)) {
      choices[key as Category] = value.toLowerCase()
    } else {
      rest.push(arg)
    }
  }
  return { choices, rest }
}

export function integrationEnv(choices: IntegrationChoices) {
  return Object.fromEntries(
    Object.entries(choices).map(([category, value]) => [
      envName(category as Category),
      value,
    ])
  )
}

/** The run's choices; an unset category is served by whatever the shop config names. */
export function chosenIntegrations(
  env: NodeJS.ProcessEnv = process.env
): IntegrationChoices {
  return Object.fromEntries(
    CATEGORIES.flatMap((category) => {
      const value = envChoice(env, category)
      return value ? [[category, value]] : []
    })
  )
}

const capitalized = (category: string) =>
  category.charAt(0).toUpperCase() + category.slice(1)

/** The demo switch's request headers for the choices (`X-Commerce-Provider: commercetools`). */
export function providerHeaders(
  choices: IntegrationChoices = chosenIntegrations()
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(choices).map(([category, value]) => [
      `x-${category}-provider`,
      value,
    ])
  )
}

/** The demo switch's cookies for the choices, as its /setup page writes them (`shopin-commerce=commercetools`). */
export function providerCookies(
  choices: IntegrationChoices = chosenIntegrations()
): { name: string; value: string }[] {
  return Object.entries(choices).map(([category, value]) => ({
    name: `shopin-${category}`,
    value,
  }))
}

/** The provider serving commerce in this run (global setup reads it from the BFF); the shop config's default is the mock. */
export function servedCommerce(env: NodeJS.ProcessEnv = process.env): string {
  return env[SERVED_COMMERCE_ENV] ?? envChoice(env, 'commerce') ?? 'mock'
}

export const isMockRun = (env: NodeJS.ProcessEnv = process.env) =>
  servedCommerce(env) === 'mock'

/** What the BFF reports serving each category, for the run's choices. */
export async function fetchCapabilities(
  bffUrl: string,
  choices: IntegrationChoices = chosenIntegrations()
): Promise<CapabilitiesResponse> {
  const res = await fetch(`${bffUrl}/capabilities`, {
    headers: providerHeaders(choices),
  })
  if (!res.ok) {
    throw new Error(`[e2e] GET ${bffUrl}/capabilities: ${res.status}`)
  }
  // The contract the endpoint answers with: a changed shape fails the run
  return CapabilitiesResponseSchema.parse(await res.json())
}

/**
 * Fails when the BFF does not serve a chosen integration (the shop config names another one, or the demo switch is
 * off); otherwise records the provider serving commerce for the workers.
 */
export function acceptCapabilities(
  capabilities: CapabilitiesResponse,
  choices: IntegrationChoices = chosenIntegrations()
) {
  const { providers } = capabilities
  const missed = Object.entries(choices).filter(([category, value]) => {
    // the demo switch's search value "commerce" is the commerce provider's own product search
    const expected =
      category === 'search' && value === 'commerce' ? providers.commerce : value
    return providers[category] !== expected
  })
  if (missed.length) {
    throw new Error(
      `[e2e] The BFF does not serve ${missed.map(([c, v]) => `${c}=${v}`).join(' ')} ` +
        `(it serves ${formatServed(capabilities)}). Name it in the shop config ` +
        '(npm run use <category> <integration>) or turn the demo switch on (npm run use demo), then rebuild.'
    )
  }
  if (providers.commerce) {
    process.env[SERVED_COMMERCE_ENV] = providers.commerce
  }
}

const formatServed = ({ providers }: CapabilitiesResponse) =>
  Object.entries(providers)
    .map(([category, provider]) => `${category}=${provider}`)
    .join(' ')

export function formatCapabilitiesReport(capabilities: CapabilitiesResponse) {
  return [
    '[e2e] Integrations (from /bff/capabilities):',
    ...Object.entries(capabilities.providers).map(
      ([category, provider]) => `[e2e]   ${category.padEnd(9)} ${provider}`
    ),
    ...Object.entries(capabilities.unavailable).map(
      ([category, reason]) =>
        `[e2e]   ${category.padEnd(9)} unavailable (${reason})`
    ),
  ].join('\n')
}
