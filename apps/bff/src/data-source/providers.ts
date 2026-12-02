import type { Category } from '@core/integration-kit'
import {
  categoriesOf,
  storefrontData,
  type LoadedPort,
  type Provider,
} from '@core/integration-kit/core'
import { config as project } from '@shopin/config'
import { currentRequest } from '../common/request-store/request-store'

type ProviderId = Provider['id']

/**
 * A provider id as a key (cookie and vault names, the identity, maps): the text the descriptor declared. A key is
 * never compared to a literal (the import-boundary lint rule refuses it).
 */
export const keyOf = (id: ProviderId): string => id as unknown as string

/** This request's providers: per category the one serving, the ones that cannot (with why). */
export interface Serving {
  providers: Partial<Record<Category, ProviderId>>
  unavailable: Partial<Record<Category, string>>
}

/** The serving port of each category (not the delegates), set once at boot. */
let serving: LoadedPort[] = []

/** Serving ports whose credentials check failed at boot: category → reason. */
const failed: Partial<Record<Category, string>> = {}

/** Delegates that cannot serve (variables missing, credentials check failed): category → id → reason. */
export const unavailableDelegates: Partial<
  Record<Category, Record<string, string>>
> = {}

export function setServing(ports: LoadedPort[]) {
  serving = ports
}

export function markFailed(category: Category, reason: string) {
  failed[category] = reason
}

const byId = new Map(project.integrations.map((i) => [i.id, i]))

/** A request's providers and the sign-in rule decided for them (internal: not part of `/bff/capabilities`). */
interface Resolved extends Serving {
  ownSignIn: boolean
}
const perRequest = new WeakMap<object, Resolved>()

/**
 * Whether sign-in is the commerce platform's own (the platform's sign-in over the same platform's commerce): one provider
 * serves auth and commerce (a vendor's parts share one id), and its descriptor requires exactly this commerce
 * (`requires: { auth: { needs: { commerce } } }`). The one rule for the hand-over between sign-in and commerce:
 * only such a sign-in gets the guest's commerce token, has the commerce session it returns kept, signs in
 * with the customer id as subject, merges the guest cart itself, and has its session end with that commerce session.
 * A sign-in that may only pair with this commerce but is another provider (the mock identity, an outside identity provider limited to one
 * shop) is an identity provider like any other: identity only, linked through the commerce port's `customers`.
 */
function ownSignInOf({ auth, commerce }: Serving['providers']): boolean {
  if (!auth || auth !== commerce) {
    return false
  }
  const needs = byId.get(auth)?.requires?.auth?.needs.commerce
  return needs !== undefined && needs === keyOf(commerce)
}

function resolve(): Resolved {
  const providers: Serving['providers'] = {}
  const unavailable: Serving['unavailable'] = {}
  // before the ports are built (and without delegates): the configured ones
  for (const category of categoriesOf(project)) {
    if (failed[category]) {
      unavailable[category] = failed[category]
      continue
    }
    const by = serving
      .find((s) => s.category === category)
      ?.port.servedBy?.() ?? {
      id: project.providers[category]!,
    }
    if ('id' in by) {
      providers[category] = by.id as ProviderId
    } else {
      unavailable[category] = by.unavailable
    }
  }
  return { providers, unavailable, ownSignIn: ownSignInOf(providers) }
}

/**
 * This request's providers (once per request). Throws outside a request: a lost request context fails instead of
 * quietly serving the defaults. Code that runs at start reads `bootProviders()`.
 */
export function currentProviders(): Resolved {
  const request = currentRequest()
  let found = perRequest.get(request)
  if (!found) {
    found = resolve()
    perRequest.set(request, found)
  }
  return found
}

/** The providers while the BFF starts (no request then): the configured ones, as a request without a choice gets. */
export const bootProviders = (): Resolved => resolve()

/** Whether this request's sign-in is the commerce platform's own (`ownSignInOf`, decided when its providers were resolved). */
export const isOwnSignIn = (): boolean => currentProviders().ownSignIn

/** The request headers the storefront variants send (CORS); none without variants. */
export const variantHeaders = (): string[] =>
  storefrontData(project).variants.dimensions.map((d) => d.header)
