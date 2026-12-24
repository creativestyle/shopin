import { CATEGORIES, type Category, type Port } from '@core/integration-kit'
import type {
  AllServices,
  AllAuthServices,
} from '@core/contracts/core/data-source-interfaces'
import type { CapabilitiesResponse } from '@core/contracts/capabilities/capabilities'
import { CommerceSearchAdapter } from '../shop/commerce-search.adapter'
import { refusePort, translatePort } from './port-errors'
import { createBreakers, type CircuitBreaker } from './circuit-breaker'
import { traceOwnPort, tracePort } from './trace-port'
import {
  isPlatformSignIn,
  type InstalledIntegration,
  type OwnCategory,
  type RequestSelection,
  type ResolvedIntegrations,
} from '../shop/shop'

/** A category the shop leaves out: its routes are not mounted, so reaching its services is a wiring error. */
function notConfigured<T extends object>(category: Category): T {
  return new Proxy({} as T, {
    get(_target, property) {
      throw new Error(
        `No ${category} integration is configured (wanted ${String(property)}).`
      )
    },
  })
}

/**
 * The services of the integrations a request uses, per category. What is installed is resolved once at start
 * (`SHOP_INTEGRATIONS`); the request's selection (the config's defaults, or a demo visitor's choice) picks among it.
 */
export class DataSourceFactory {
  constructor(
    private readonly integrations: ResolvedIntegrations,
    private readonly ports: ReadonlyMap<InstalledIntegration, unknown>,
    private readonly request: RequestSelection,
    /** The integrations whose platform rejected the credentials at start */
    private readonly unavailable: ReadonlySet<InstalledIntegration> = new Set(),
    /** One per integration with a classifier, for the process's life */
    private readonly breakers: ReadonlyMap<
      InstalledIntegration,
      CircuitBreaker
    > = new Map()
  ) {}

  private chosen(category: Category): InstalledIntegration | undefined {
    return this.integrations.byCategory[category].find(
      ({ id }) => id === this.request.selection[category]
    )
  }

  /** Whether the request's integration for the category can serve it (a category left out counts as available). */
  isAvailable(category: Category): boolean {
    const chosen = this.chosen(category)
    return !chosen || !this.unavailable.has(chosen)
  }

  /** The chosen integration's port, its calls traced. */
  private port<C extends Category>(category: C): Port<C> | undefined {
    const chosen = this.chosen(category)
    return (
      chosen && tracePort(this.guarded(chosen, category), category, chosen.id)
    )
  }

  /** The port, its failures read by the integration's own classifier and counted by its breaker when it has one. */
  private guarded<C extends Category>(
    chosen: InstalledIntegration,
    category: C
  ): Port<C> {
    const port = this.ports.get(chosen) as Port<C>
    if (this.unavailable.has(chosen)) {
      return refusePort(port, category)
    }
    const { classifyError } = chosen.integration
    if (!classifyError) {
      return port
    }
    const translated = translatePort(port, classifyError)
    return this.breakers.get(chosen)?.guard(translated, category) ?? translated
  }

  /** The port of a shop's own category (declared in the shop config's `categories`), from its configured integration. */
  own<P>(category: OwnCategory): P {
    const ids = this.integrations.shop.own
    if (!Object.hasOwn(ids, category)) {
      throw new Error(`No shop category "${category}" is declared.`)
    }
    const chosen = this.integrations.all.find(
      ({ id, integration }) =>
        id === ids[category]![0] && integration.descriptor.category === category
    )
    if (!chosen) {
      throw new Error(`No ${category} integration is configured.`)
    }
    return traceOwnPort(this.ports.get(chosen) as P, category, chosen.id)
  }

  private id(category: Category): string | undefined {
    return this.request.selection[category]
  }

  getServices(): AllServices {
    const commerce = this.port('commerce')!.getServices()
    const cms = this.port('cms')?.getServices()
    return {
      ...commerce,
      // No search integration: the commerce integration's own product search
      searchService:
        this.port('search')?.getServices().searchService ??
        new CommerceSearchAdapter(commerce.productSearchService),
      pageService: cms?.pageService ?? notConfigured('cms'),
      layoutService: cms?.layoutService ?? notConfigured('cms'),
      paymentService:
        this.port('psp')?.getServices().paymentService ?? notConfigured('psp'),
    }
  }

  getAuthServices(): AllAuthServices {
    return this.port('auth')?.getAuthServices() ?? notConfigured('auth')
  }

  /** The active commerce, by integration id: the key of the customer linked in the session. */
  commerceId(): string {
    return this.id('commerce')!
  }

  /** See `isPlatformSignIn` in shop.ts. */
  isPlatformSignIn(): boolean {
    return isPlatformSignIn(this.integrations, this.request)
  }

  getCapabilities(): CapabilitiesResponse {
    const id = (category: Category) => this.id(category) ?? null
    return {
      demo: this.integrations.shop.demo,
      selection: this.request.key,
      integrations: {
        commerce: this.commerceId(),
        search: id('search'),
        cms: id('cms'),
        psp: id('psp'),
        auth: id('auth'),
      },
      unavailable: Object.fromEntries(
        CATEGORIES.filter((category) => !this.isAvailable(category)).map(
          (category) => [category, 'credentials-rejected' as const]
        )
      ),
      leftOut: Object.fromEntries(
        CATEGORIES.flatMap((category) => {
          const ids = this.integrations.leftOut[category]
          return ids ? [[category, ids]] : []
        })
      ),
    }
  }
}

/** The module's `useFactory`: each request's factory, every request sharing one breaker per classified
 * integration for the process's life. `ports` in the order of `integrations.all`. */
export function factoryFor(integrations: ResolvedIntegrations) {
  const breakers = createBreakers(integrations.all)
  return (
    selection: RequestSelection,
    unavailable: ReadonlySet<InstalledIntegration>,
    ...ports: unknown[]
  ) =>
    new DataSourceFactory(
      integrations,
      new Map(integrations.all.map((installed, i) => [installed, ports[i]])),
      selection,
      unavailable,
      breakers
    )
}
