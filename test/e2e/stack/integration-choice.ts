/**
 * Which integration serves each category in a run: what `npm run setup` installed from the shop config
 * (`@config/shop/config`). Another integration is a config change (`npm run use <category> <integration> …`, then
 * `npm run setup` and a new build), not a run option. What actually served each category comes from the BFF:
 * `GET /bff/capabilities`.
 */

// The config alone: loads none of the integrations
import { config } from '@config/shop/config'
import type { Choice, ShopConfig } from '@core/integration-kit'
import {
  OPTIONAL_SORT_OPTIONS,
  type OptionalSortOption,
} from '@config/constants'
import {
  CapabilitiesResponseSchema,
  type CapabilitiesResponse,
} from '@core/contracts/capabilities/capabilities'
import { SYNTHETIC_TRAFFIC_HEADERS } from '../config'

const shop: ShopConfig = config
const first = (choices?: Choice | Choice[]) => {
  const choice = [choices ?? []].flat()[0]
  return typeof choice === 'object' ? choice.use : choice
}

export interface IntegrationSet {
  demo: boolean
  /** The config's default per category (a demo visitor may choose others) */
  serves: {
    commerce: string
    search?: string
    cms?: string
    psp?: string
    auth?: string
  }
}

export function resolveIntegrations(): IntegrationSet {
  return {
    demo: shop.demo,
    serves: {
      commerce: first(shop.commerce)!,
      search: first(shop.search),
      cms: first(shop.cms),
      psp: first(shop.psp),
      auth: first(shop.auth),
    },
  }
}

export const isMockRun = (set: IntegrationSet) => set.serves.commerce === 'mock'

/** The optional sorts commercetools commerce offers by the shop config: best-selling with its `bestSellingDays` */
export function commercetoolsOptionalSorts(
  config: ShopConfig = shop
): OptionalSortOption[] {
  const commercetools = [config.commerce]
    .flat()
    .find(
      (choice) => typeof choice === 'object' && choice.use === 'commercetools'
    )
  return typeof commercetools === 'object' &&
    commercetools.options.bestSellingDays !== undefined
    ? [OPTIONAL_SORT_OPTIONS.BEST_SELLING]
    : []
}

/** Whether the run's shop offers sign-in: its config has an auth line (a demo visitor cannot leave it out). */
export const signsIn = (set: IntegrationSet) => set.serves.auth !== undefined

/** What the BFF reports serving each category. */
export async function fetchCapabilities(
  bffUrl: string
): Promise<CapabilitiesResponse> {
  const res = await fetch(`${bffUrl}/capabilities`, {
    headers: SYNTHETIC_TRAFFIC_HEADERS,
  })
  if (!res.ok) {
    throw new Error(`[e2e] GET ${bffUrl}/capabilities: ${res.status}`)
  }
  // The contract the endpoint answers with: a changed shape fails the run
  return CapabilitiesResponseSchema.parse(await res.json())
}

export function formatCapabilitiesReport(capabilities: CapabilitiesResponse) {
  return [
    `[e2e] Integrations (${capabilities.demo ? 'demo' : 'shop'} config, from /bff/capabilities):`,
    ...Object.entries(capabilities.integrations).map(
      ([category, integration]) =>
        `[e2e]   ${category.padEnd(9)} ${integration ?? '-'}`
    ),
  ].join('\n')
}
