import {
  CustomerContext,
  PortOptions,
  RequestContext,
  TokenVault,
  type Category,
  type Port,
  type PortDefinition,
  type VaultEntry,
} from '../index'
import { translatePortErrors } from '../core/port-errors'
import { refuseValues } from '../core/load-ports'

const PORT = Symbol('port under test')

/** The part of `@nestjs/testing` used here. */
interface TestingBuilder {
  overrideProvider(token: unknown): {
    useValue(value: unknown): TestingBuilder
    useClass(type: unknown): TestingBuilder
    useFactory(options: {
      factory: unknown
      inject?: unknown[]
    }): TestingBuilder
  }
  compile(): Promise<{ get(token: unknown): unknown }>
}
interface NestTesting {
  Test: { createTestingModule(metadata: object): TestingBuilder }
}

/** The token a provider registers. */
const tokenOf = (p: unknown) =>
  typeof p === 'function' ? p : (p as { provide: unknown }).provide

/** An in-memory token vault: what the BFF's encrypted cookie holds, for one test. */
class MemoryVault extends TokenVault {
  private entry?: VaultEntry
  async get() {
    return this.entry
  }
  async set(tokens: Omit<VaultEntry, 'customer'>, customer: boolean) {
    this.entry = { ...tokens, customer }
  }
  clear() {
    this.entry = undefined
  }
}

/** What a translated port error is thrown as here: the meaning's status, the platform's error as `cause`. */
class PortFailure extends Error {
  override name = 'PortFailure'
  constructor(
    readonly status: number,
    message: string | undefined,
    cause: unknown
  ) {
    super(message ?? `The platform error means ${status}`, { cause })
  }
}

/**
 * Builds a port as the BFF does: its own Nest providers and imports, `PortOptions`, an in-memory `TokenVault`, a
 * `CustomerContext` (a guest unless `customerId` is given) and an en-US `RequestContext` (`locales` sets the
 * shop's locales it lists). `providers` replaces what the port or the BFF provides (a fake API client), wherever it
 * lives, `shared` included, and adds anything else as the BFF's global providers are added (a logger). Its errors are translated as the BFF translates them (the port's
 * `errors`, then the network check: `translatePortErrors`), a meaning thrown with its `status`; an error that already
 * has a status (a Nest exception the port threw, `getStatus()`) is kept. Needs `@nestjs/testing`.
 */
export async function buildPort<C extends Category>(
  definition: PortDefinition<C>,
  setup: {
    /** The storefront's base URL the port sees (`RequestContext.storefrontUrl`), e.g. for a payment return link. */
    storefrontUrl: string
    options?: Record<string, string | undefined>
    providers?: unknown[]
    customerId?: string
    /** The shop's locales the port sees (`RequestContext.locales`), the first is the default; en-US alone if not given. */
    locales?: readonly string[]
  }
): Promise<Port<C>> {
  // required when called, and typed here: the kit also builds where @nestjs/testing is not installed (storefront)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Test } = require('@nestjs/testing') as NestTesting
  const context: RequestContext = {
    header: () => undefined,
    storefrontUrl: setup.storefrontUrl,
    getCurrentLanguage: () => 'en-US',
    locales: setup.locales ?? ['en-US'],
  }
  // what the BFF provides to every port, as it does: options and the request context are seen by everything,
  // the vault and the customer only by the port's own providers, never by `shared`
  const given = [
    { provide: PortOptions, useValue: Object.freeze({ ...setup.options }) },
    { provide: RequestContext, useValue: context },
  ]
  refuseValues(definition, `port ${definition.category}`)
  const shared = definition.shared ?? []
  // a fake for something the port or the BFF provides replaces it wherever it lives; any other is a global
  const own = new Set(
    [...shared, ...(definition.providers ?? [])]
      .map(tokenOf)
      .concat([PortOptions, RequestContext, TokenVault, CustomerContext])
  )
  const fakes = (setup.providers ?? []) as Record<string, unknown>[]
  const globals = [...given, ...fakes.filter((f) => !own.has(tokenOf(f)))] as {
    provide: unknown
  }[]
  let builder = Test.createTestingModule({
    imports: [
      {
        module: class PortContext {},
        global: true,
        providers: globals,
        exports: globals.map(tokenOf),
      },
      {
        module: class SharedPart {},
        imports: (definition.imports ?? []) as never[],
        providers: shared as never[],
        exports: shared.map(tokenOf) as never[],
      },
      ...((definition.imports ?? []) as never[]),
    ],
    providers: [
      { provide: TokenVault, useClass: MemoryVault },
      {
        provide: CustomerContext,
        useValue: { customerId: async () => setup.customerId },
      },
      ...((definition.providers ?? []) as never[]),
      {
        provide: PORT,
        inject: (definition.inject ?? []) as never[],
        useFactory: definition.useFactory,
      },
    ],
  })
  for (const fake of fakes.filter((f) => own.has(tokenOf(f)))) {
    const o = builder.overrideProvider(tokenOf(fake))
    builder =
      'useValue' in fake
        ? o.useValue(fake.useValue)
        : 'useClass' in fake
          ? o.useClass(fake.useClass)
          : o.useFactory({
              factory: fake.useFactory,
              inject: fake.inject as unknown[],
            })
  }
  const module = await builder.compile()
  return translatePortErrors(module.get(PORT) as Port<C>, definition.category, {
    errors: definition.errors,
    keep: (error) =>
      typeof (error as { getStatus?: unknown })?.getStatus === 'function',
    raise: (meaning, cause) =>
      new PortFailure(meaning.status, meaning.message, cause),
  })
}
