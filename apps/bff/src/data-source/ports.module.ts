import {
  Logger,
  Module,
  Scope,
  type DynamicModule,
  type Provider,
  type Type,
} from '@nestjs/common'
import { ContextIdFactory, ModuleRef, REQUEST } from '@nestjs/core'
import {
  ConfigError,
  CustomerContext,
  Delegates,
  PortOptions,
  RequestContext,
  ServingPorts,
  TokenVault,
  type Category,
} from '@core/integration-kit'
import {
  CATEGORIES,
  categoriesOf,
  loadPorts,
  readsOf,
  type LoadedPort,
} from '@core/integration-kit/core'
import type { AllServices } from '@core/contracts/core/data-source-interfaces'
import { I18N_CONFIG } from '@config/constants'
import { config as project } from '@shopin/config'
import { linkedCustomerOf } from '../common/session/session.service'
import { VaultService } from '../common/vault/vault.service'
import { TokenEncryptionService } from '../common/token-management/token-encryption.service'
import { currentRequest } from '../common/request-store/request-store'
import { frontendUrl } from '../common/frontend-url'
import {
  bootProviders,
  keyOf,
  markFailed,
  setServing,
  unavailableDelegates,
} from './providers'
import { CommerceSearchProvider } from '@core/contracts/product-search/commerce-search'
import { withPortErrors } from './port-errors'

/**
 * Injectable: this request's serving port per category (commerce always; the others and the shop's own kinds when
 * configured). The BFF's own token, so a lookup never lands on a port module's view; shop features read the same
 * ports through the kit's `ServingPorts`.
 */
export abstract class Ports extends ServingPorts {}

/** Injectable: the services of this request's serving ports (what features call). */
export abstract class Services implements AllServices {
  abstract readonly productService: AllServices['productService']
  abstract readonly productCollectionService: AllServices['productCollectionService']
  abstract readonly productSearchService: AllServices['productSearchService']
  abstract readonly navigationService: AllServices['navigationService']
  abstract readonly cartService: AllServices['cartService']
  abstract readonly cartPaymentService: AllServices['cartPaymentService']
  abstract readonly storeConfigService: AllServices['storeConfigService']
  abstract readonly paymentService: AllServices['paymentService']
  abstract readonly customerService: AllServices['customerService']
  abstract readonly customerAddressService: AllServices['customerAddressService']
  abstract readonly orderService: AllServices['orderService']
  abstract readonly wishlistService: AllServices['wishlistService']
  abstract readonly pageService: AllServices['pageService']
  abstract readonly layoutService: AllServices['layoutService']
  abstract readonly searchService: AllServices['searchService']
}

let loaded: LoadedPort[] = []

/** The ports this BFF runs (category and provider), for diagnostics and tests. */
export const loadedPorts = (): readonly LoadedPort[] => loaded

/** The categories at least one configured provider serves (SHOPin's and the shop's own kinds). */
const SERVED = new Set(categoriesOf(project))

/** Every category and kind a port may read: SHOPin's five and the configured shop kinds. */
const KNOWN = new Set<string>([...CATEGORIES, ...categoriesOf(project)])

/**
 * The controllers of a feature module and of every module it imports, at any depth (a static import or a dynamic
 * module's `module`, `controllers` and `imports`): what the `@Reads` check must see.
 */
function controllersOf(module: unknown, seen = new Set<unknown>()): Type[] {
  const dynamic = module as Partial<DynamicModule> | undefined
  const type = (dynamic?.module ?? module) as Type | undefined
  if (!type || seen.has(module)) {
    return []
  }
  seen.add(module)
  const meta = (key: string) =>
    (Reflect.getMetadata(key, type) ?? []) as unknown[]
  return [
    ...(meta('controllers') as Type[]),
    ...((dynamic?.module ? dynamic.controllers : []) ?? []),
    ...[...meta('imports'), ...((dynamic?.module ? dynamic.imports : []) ?? [])]
      // forwardRef(() => X) as Nest takes it
      .map((i) => (i as { forwardRef?: () => unknown })?.forwardRef?.() ?? i)
      .flatMap((i) => controllersOf(i, seen)),
  ]
}

/** The shop's own BFF feature modules (`features` in shopin.config.ts). */
export const shopFeatures = (): Type[] =>
  (project.features ?? []) as unknown as Type[]

/**
 * Feature modules to mount: those whose controllers' categories (`@Reads`), in the module and every module it
 * imports, are all served. Refuses to boot when a controller does not declare `@Reads`.
 */
export function mountable(modules: Type[]): Type[] {
  const undeclared: string[] = []
  const mounted = modules.filter((m) =>
    controllersOf(m).every((controller) => {
      const categories = readsOf(controller)
      if (!categories) {
        undeclared.push(controller.name)
      }
      return (categories ?? []).every((c) => SERVED.has(c))
    })
  )
  if (undeclared.length) {
    throw new ConfigError(
      `BFF: controllers without @Reads(...) (from @core/integration-kit): ${undeclared.join(', ')}`
    )
  }
  return mounted
}

/** Headers that carry the shopper's credentials: only the BFF reads them (its session, the vault). */
const CREDENTIAL_HEADERS = new Set(['cookie', 'authorization'])

/** RequestContext: a singleton accessor of the request in progress (a `shared` provider sees it too). */
const requestContext = (): RequestContext => ({
  header(name: string) {
    const key = name.toLowerCase()
    if (CREDENTIAL_HEADERS.has(key)) {
      throw new Error(
        `RequestContext.header('${name}'): a port never reads the shopper's credentials; the BFF hands them over (TokenVault, CustomerContext)`
      )
    }
    const value = currentRequest().headers[key]
    return Array.isArray(value) ? value[0] : value
  },
  get storefrontUrl() {
    return frontendUrl()
  },
  getCurrentLanguage() {
    return (currentRequest().language as string) || I18N_CONFIG.defaultLocale
  },
  locales: I18N_CONFIG.supportedLocales,
})

/** Each request's serving ports: Nest builds them per request, like everything that reads them. */
const servingOf = new WeakMap<object, ServingPorts>()

/**
 * ServingPorts as a port sees it: this request's ports, read when the port serves a request (an enricher of commerce
 * reads the shop's `orderRules` port per cart). A port is built before the others are, so it may not read them while
 * it is built, and never outside a request.
 */
const servingLater = new Proxy({} as ServingPorts, {
  get: (_, key) =>
    typeof key === 'string' && KNOWN.has(key)
      ? (
          servingOf.get(currentRequest()) as unknown as Record<string, unknown>
        )?.[key]
      : undefined,
})

/**
 * Every port provider is built per request (Nest request scope, which Nest carries into everything that reads a
 * port): what a service keeps in a field or a closure ends with the shopper's request. Nest ignores the scope of a
 * value, so a value is refused when the ports load (`refuseValues`).
 */
function perRequest(provider: unknown): Provider {
  if (typeof provider === 'function') {
    return {
      provide: provider,
      useClass: provider as Type,
      scope: Scope.REQUEST,
    }
  }
  return { ...(provider as object), scope: Scope.REQUEST } as Provider
}

/** Fresh Nest module class per port, so two ports never share a module instance. */
const portModule = (name: string) =>
  Object.defineProperty(class {}, 'name', { value: name }) as Type

/**
 * The Nest module around one port: the integration's providers, its options, its own vault entry, the
 * customer it acts for. RequestContext is global (an integration's own sub-modules read it too).
 */
function portModuleOf(
  { port, options, category, id }: LoadedPort,
  token: symbol,
  delegates: { module: DynamicModule; token: symbol; id: string }[] = []
): DynamicModule {
  // the port's `shared` providers in a module of their own, built once: they see the port's options and nothing
  // built per request (vault, customer, the port's providers), so one that tries does not start
  const shared: DynamicModule = {
    module: portModule(`${id}:${category}:shared`),
    imports: (port.imports ?? []) as DynamicModule[],
    providers: [
      { provide: PortOptions, useValue: Object.freeze({ ...options }) },
      ...((port.shared ?? []) as Provider[]),
    ],
    exports: [
      PortOptions,
      ...(port.shared ?? []).map((p) =>
        typeof p === 'function' ? p : (p as { provide: Type }).provide
      ),
    ],
  }
  const vault = (enc: TokenEncryptionService) => () =>
    VaultService.forRequest(currentRequest(), enc).forPart(category, keyOf(id))
  return {
    module: portModule(`${id}:${category}`),
    imports: [
      ...((port.imports ?? []) as DynamicModule[]),
      shared,
      ...delegates.map((d) => d.module),
    ],
    providers: [
      {
        provide: Delegates,
        scope: Scope.REQUEST,
        inject: delegates.map((d) => d.token),
        useFactory: (...instances: unknown[]): Delegates => ({
          ports: Object.fromEntries(
            delegates.map((d, i) => [d.id, instances[i]])
          ),
          unavailable: (unavailableDelegates[category] ??= {}),
        }),
      },
      ...(port.providers ?? []).map((p) => perRequest(p)),
      { provide: ServingPorts, useValue: servingLater },
      {
        provide: TokenVault,
        inject: [TokenEncryptionService],
        useFactory: (enc: TokenEncryptionService): TokenVault => {
          const v = vault(enc)
          return {
            get: () => v().get(),
            set: (t, c) => v().set(t, c),
            clear: () => v().clear(),
          }
        },
      },
      {
        provide: CustomerContext,
        inject: [TokenEncryptionService],
        useFactory: (enc: TokenEncryptionService): CustomerContext => ({
          customerId: () => linkedCustomerOf(currentRequest(), enc, keyOf(id)),
        }),
      },
      {
        provide: token,
        scope: Scope.REQUEST,
        inject: (port.inject ?? []) as Type[],
        // the integration's own error translation on every service call (sign-in flows excluded); awaited only
        // when it is a promise, so a port is never read as one (`then`)
        useFactory: async (...deps: never[]) => {
          const built = port.useFactory(...deps)
          return withPortErrors(
            built instanceof Promise ? await built : built,
            category,
            port.errors
          )
        },
      },
    ],
    exports: [token],
  }
}

const logger = new Logger('Providers')

/** The serving port per category among `ports`' instances (delegates left out). */
const servingFrom = (ports: readonly LoadedPort[], instances: unknown[]) =>
  Object.fromEntries(
    ports.flatMap((p, i) => (p.via ? [] : [[p.category, instances[i]]]))
  ) as unknown as ServingPorts

/** Done once the start-up checks ran (a provider, so Nest runs it while the BFF starts). */
const CHECKED_AT_START = Symbol('ports checked at start')

/**
 * What public responses (`/bff/capabilities`, the demo's `/bff/switch`) say about an unavailable provider: a fixed
 * code, never the check's message (it names the vendor host, credential variables, statuses, a project key). The
 * full reason is in the start-up log.
 */
export const UNAVAILABLE = {
  check: 'credentials check failed',
  notConfigured: 'not configured',
} as const

/** How long one credentials check may take at boot. */
const PROBE_MS = 5000

/**
 * Each port's own credentials check (`probe` on its definition), once, in parallel, at boot: a failure marks the
 * provider unavailable with the reason (a delegate: for the integration serving through it). One rule for every
 * category and vendor: the BFF starts, `/bff/capabilities` names the reason, the storefront shows the category as
 * not available.
 */
async function probe(instances: unknown[]): Promise<void> {
  // each port's check judges its own category (a vendor's parts check different things: commerce its credentials,
  // sign-in its scopes); a port without a check of its own follows any failed check of the same instance
  const instance = (via: unknown, id: unknown) =>
    `${via ? keyOf(via as never) : ''}>${keyOf(id as never)}`
  const failed = new Map<string, string>()
  const failedCategory = new Map<string, string>()
  await Promise.all(
    loaded.map(async ({ port, id, via }, i) => {
      if (!port.probe) {
        return
      }
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          port.probe(instances[i] as never, loaded[i]!.options),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`no answer within ${PROBE_MS / 1000} s`)),
              PROBE_MS
            )
          }),
        ])
      } catch (error) {
        const reason = `its credentials check failed (${(error as Error)?.message ?? String(error)})`
        failed.set(instance(via, id), reason)
        failedCategory.set(
          `${instance(via, id)}|${loaded[i]!.category}`,
          reason
        )
      } finally {
        clearTimeout(timer)
      }
    })
  )
  for (const { category, id, via, port } of loaded) {
    const detail = port.probe
      ? failedCategory.get(`${instance(via, id)}|${category}`)
      : failed.get(instance(via, id))
    if (!detail) {
      continue
    }
    // the detail (host, variable names, status) only in the log; /bff/capabilities is public: a fixed code there
    logger.warn(
      `"${keyOf(id)}" (${category}${via ? `, through "${keyOf(via as never)}"` : ''}) is unavailable: ${detail}`
    )
    if (via) {
      ;(unavailableDelegates[category] ??= {})[keyOf(id)] = UNAVAILABLE.check
    } else {
      markFailed(category, UNAVAILABLE.check)
    }
  }
}

/** Sign-in through another integration's auth port needs a commerce port that supplies `customers`. */
function assertLinkable(ports: ServingPorts): void {
  const through = (c: Category) =>
    loaded.some((p) => p.category === c && !p.via && p.port.servedBy)
  if (!ports.auth || through('auth') || through('commerce')) {
    return
  }
  const { providers, ownSignIn } = bootProviders()
  // a sign-in or commerce provider whose credentials check failed is unavailable: nothing to link
  if (!providers.auth || !providers.commerce) {
    return
  }
  // the commerce platform's own sign-in links nothing; every other sign-in links through `customers`
  if (!ownSignIn && !ports.commerce.customers) {
    throw new ConfigError(
      `shopin.config: sign-in through "${providers.auth}" needs the commerce integration to link customer accounts, and "${providers.commerce}" does not (its README says whether a setting allows it)`
    )
  }
}

/**
 * Loads the serving ports at boot: reads each port's declared variables (and nothing else), hands them
 * over as `PortOptions`; Nest builds `Ports` and `Services` per request. An integration that serves through others
 * (`delegates`) gets their ports, each loaded with its own options, vault and customer, as `Delegates`.
 */
@Module({})
export class PortsModule {
  static forRoot(): DynamicModule {
    const found = loadPorts(project, {
      get: (name) => process.env[name],
      locales: I18N_CONFIG.supportedLocales,
    })
    loaded = found.ports
    for (const { category, id, reason } of found.unavailable) {
      logger.warn(`"${keyOf(id)}" (${category}) cannot serve: ${reason}`)
      ;(unavailableDelegates[category] ??= {})[keyOf(id)] =
        UNAVAILABLE.notConfigured
    }
    const tokens = loaded.map((p) => Symbol(`${p.id} ${p.category} port`))
    // a delegate's module is imported by the module of the port serving through it
    const modules: DynamicModule[] = []
    loaded.forEach((p, i) => {
      const delegates = loaded.flatMap((d, k) =>
        d.via === p.id && d.category === p.category && !p.via
          ? [{ module: modules[k]!, token: tokens[k]!, id: keyOf(d.id) }]
          : []
      )
      modules[i] = portModuleOf(p, tokens[i]!, delegates)
    })
    const ports = loaded
    return {
      module: PortsModule,
      global: true,
      imports: modules,
      providers: [
        { provide: RequestContext, useFactory: requestContext },
        {
          // the credentials checks, once, on an instance of each port that never serves a request
          provide: CHECKED_AT_START,
          inject: [ModuleRef],
          useFactory: async (moduleRef: ModuleRef) => {
            const atBoot = ContextIdFactory.create()
            const instances = await Promise.all(
              tokens.map((token) =>
                moduleRef.resolve(token, atBoot, { strict: false })
              )
            )
            setServing(ports.filter((port) => !port.via))
            await probe(instances)
            assertLinkable(servingFrom(ports, instances))
            return true
          },
        },
        {
          // per request (its ports are): this request's own ports, which a port reads through ServingPorts too
          provide: Ports,
          inject: [REQUEST, ...tokens],
          useFactory: (req: object, ...instances: unknown[]) => {
            const chosen = servingFrom(ports, instances)
            servingOf.set(req, chosen)
            return chosen
          },
        },
        {
          provide: Services,
          inject: [Ports],
          useFactory: (p: Ports): Services => {
            // members are read when a feature uses them, never while building: a category marked unavailable is
            // not reached, and a port that serves through delegates reads them for the request in progress
            const services = {} as Services
            const forward = (
              port: object | undefined,
              keys = Object.keys(port ?? {}),
              read = (key: string) => (port as Record<string, unknown>)[key]
            ) =>
              keys.forEach((key) =>
                Object.defineProperty(services, key, {
                  enumerable: true,
                  get: () => read(key),
                })
              )
            forward(
              p.commerce,
              Object.keys(p.commerce).filter((k) => k.endsWith('Service'))
            )
            forward(p.cms)
            forward(p.psp)
            // no search integration configured: the commerce integration's own product search serves it
            forward(
              undefined,
              ['searchService'],
              () =>
                p.search?.searchService ??
                new CommerceSearchProvider(p.commerce.productSearchService)
            )
            return services
          },
        },
        // the kit's token, for shop features: the same per-request ports (a port module has its own view)
        { provide: ServingPorts, useExisting: Ports },
      ],
      exports: [RequestContext, Ports, ServingPorts, Services],
    }
  }
}
