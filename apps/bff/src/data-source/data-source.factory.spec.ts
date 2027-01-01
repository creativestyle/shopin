import { ServiceUnavailableException } from '@nestjs/common'
import { PlatformAnswerError } from '@core/integration-kit'
import { CommerceSearchAdapter } from '../shop/commerce-search.adapter'
import {
  outsideSignIn,
  resolveIntegrations,
  selectionFor,
  serves,
  type InstalledIntegration,
  type ResolvedIntegrations,
} from '../shop/shop'
import { DataSourceFactory, factoryFor } from './data-source.factory'
import { BREAKER_FAILURES, CircuitBreaker } from './circuit-breaker'

function stubPackage(id: string, category: string): InstalledIntegration {
  return {
    id,
    integration: {
      descriptor: { category, name: id, description: id, env: [], options: {} },
      module: class {},
      port: `${id}-${category}`,
    },
  }
}

const installed = [
  stubPackage('mock', 'commerce'),
  stubPackage('mock', 'cms'),
  stubPackage('mock', 'psp'),
  stubPackage('mock', 'auth'),
  stubPackage('acme', 'search'),
]

const productSearchService = {
  searchProducts: jest.fn(async () => ({
    products: [{ name: 'Blue shirt' }],
    total: 1,
  })),
}
const ports: Record<string, unknown> = {
  'mock-commerce': {
    getServices: () => ({
      productSearchService,
      cartService: { name: 'mock-cart' },
    }),
  },
  'mock-cms': {
    getServices: () => ({
      pageService: { name: 'mock-page' },
      layoutService: { name: 'mock-layout' },
    }),
  },
  'mock-psp': {
    getServices: () => ({ paymentService: { name: 'mock-payment' } }),
  },
  'mock-auth': {
    getAuthServices: () => ({ loginService: { name: 'mock-login' } }),
  },
  'acme-search': {
    getServices: () => ({ searchService: { name: 'acme-search' } }),
  },
  'acme-reviews': { name: 'acme-reviews-port' },
}

function createFactory(config: Record<string, unknown>, packages = installed) {
  const integrations = resolveIntegrations(config, packages)
  return new DataSourceFactory(
    integrations,
    new Map(
      integrations.all.map((i) => [i, ports[i.integration.port as string]])
    ),
    selectionFor(integrations, undefined)
  )
}

const allMock = {
  demo: false,
  commerce: 'mock',
  cms: 'mock',
  psp: 'mock',
  auth: 'mock',
}

describe('DataSourceFactory', () => {
  it("serves each category from the configured integration's port", () => {
    const factory = createFactory(allMock)
    const services = factory.getServices()

    expect(services.cartService).toEqual({ name: 'mock-cart' })
    expect(services.pageService).toEqual({ name: 'mock-page' })
    expect(services.paymentService).toEqual({ name: 'mock-payment' })
    expect(factory.getAuthServices()).toEqual({
      loginService: { name: 'mock-login' },
    })
  })

  it("takes only its category's services from each port: a cms port cannot replace commerce's", () => {
    const cms = ports['mock-cms'] as { getServices: () => object }
    const own = cms.getServices
    cms.getServices = () => ({ ...own(), cartService: { name: 'cms-cart' } })
    try {
      expect(createFactory(allMock).getServices().cartService).toEqual({
        name: 'mock-cart',
      })
    } finally {
      cms.getServices = own
    }
  })

  it('serves search from the search integration when one is configured', () => {
    const factory = createFactory({ ...allMock, search: 'acme' })

    expect(factory.getServices().searchService).toEqual({
      name: 'acme-search',
    })
  })

  it("serves search from the commerce integration's own product search when none is configured", async () => {
    const { searchService } = createFactory(allMock).getServices()

    expect(searchService).toBeInstanceOf(CommerceSearchAdapter)
    await expect(
      searchService.searchProducts({ query: 'blue', language: 'en-US' })
    ).resolves.toMatchObject({ products: [{ name: 'Blue shirt' }], total: 1 })
    expect(productSearchService.searchProducts).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'blue' })
    )
  })

  it('refuses to hand out the services of a category the shop leaves out', () => {
    const factory = createFactory({ demo: false, commerce: 'mock' })

    expect(() => factory.getServices().pageService.getPage).toThrow(
      'No cms integration is configured'
    )
    expect(() => factory.getAuthServices().loginService).toThrow(
      'No auth integration is configured'
    )
  })

  it('reports the integration serving each category', () => {
    expect(createFactory(allMock).getCapabilities()).toEqual({
      demo: false,
      selection: 'shop',
      // no search integration: the commerce integration's own search
      integrations: {
        commerce: 'mock',
        search: null,
        cms: 'mock',
        psp: 'mock',
        auth: 'mock',
      },
      unavailable: {},
      leftOut: {},
    })
    expect(
      createFactory({ demo: false, commerce: 'mock' }).getCapabilities()
        .integrations
    ).toEqual({
      commerce: 'mock',
      search: null,
      cms: null,
      psp: null,
      auth: null,
    })
  })

  it("loads the integration of a shop's own category with the others (its Nest module is imported)", () => {
    const reviews = stubPackage('acme', 'reviews')
    const { all } = resolveIntegrations(
      { ...allMock, categories: ['reviews'], reviews: 'acme' },
      [...installed, reviews]
    )
    expect(all).toContain(reviews)
  })

  // The committed config declares no own category, so its type admits none: these tests use their own config
  const reviews = 'reviews' as never

  it("hands out a shop's own category's port by its name; a category the shop does not declare is refused", () => {
    const shop = [...installed, stubPackage('acme', 'reviews')]
    const declared = { ...allMock, categories: ['reviews'] }
    const factory = createFactory({ ...declared, reviews: 'acme' }, shop)
    expect(factory.own(reviews)).toBe(ports['acme-reviews'])
    // @ts-expect-error own() takes only the categories the shop config declares
    expect(() => factory.own('ratings')).toThrow(
      'No shop category "ratings" is declared.'
    )
    expect(() => createFactory(declared, shop).own(reviews)).toThrow(
      'No reviews integration is configured.'
    )
  })

  it("serves a shop's own category only while an integration is configured for it, so its routes go with `use <category> none`", () => {
    const shop = [...installed, stubPackage('acme', 'reviews')]
    const declared = { ...allMock, categories: ['reviews'] }
    expect(serves(reviews, resolveIntegrations(declared, shop))).toBe(false)
    expect(
      serves(
        reviews,
        resolveIntegrations({ ...declared, reviews: 'acme' }, shop)
      )
    ).toBe(true)
    expect(serves('cms', resolveIntegrations(declared, shop))).toBe(true)
    expect(
      serves(
        'cms',
        resolveIntegrations({ demo: false, commerce: 'mock' }, installed)
      )
    ).toBe(false)
  })

  it('stops at start when the config names an integration setup did not install', () => {
    expect(() =>
      resolveIntegrations({ ...allMock, commerce: 'acme' }, installed)
    ).toThrow(
      /run npm run setup\.\n {2}- No commerce integration "acme"\. Available for commerce: mock\./
    )
  })
})

describe('whether the shop can sign in outside the commerce platform (fixed at start)', () => {
  const platformAuth: InstalledIntegration = {
    id: 'acme',
    integration: {
      ...stubPackage('acme', 'auth').integration,
      descriptor: {
        ...stubPackage('acme', 'auth').integration.descriptor,
        requires: { commerce: 'acme' },
      },
    },
  }
  const shop = [stubPackage('acme', 'commerce'), platformAuth, ...installed]
  const config = { demo: false, commerce: 'acme' }

  it.each([
    ["the platform's own sign-in only", { auth: 'acme' }, false],
    ['a sign-in that is no platform’s own', { auth: 'mock' }, true],
    ['no sign-in at all (guests only)', {}, true],
  ])('%s', (_, auth, expected) => {
    expect(
      outsideSignIn(resolveIntegrations({ ...config, ...auth }, shop))
    ).toBe(expected)
  })
})

describe('DataSourceFactory platform failures', () => {
  const platformError = Object.assign(new Error('upstream down'), {
    statusCode: 503,
  })
  const failing = { fail: jest.fn(async () => Promise.reject(platformError)) }
  const failingPorts: Record<string, unknown> = {
    commerce: {
      getServices: () => ({
        cartService: failing,
        productSearchService: failing,
      }),
    },
    cms: {
      getServices: () => ({ pageService: failing, layoutService: failing }),
    },
    psp: { getServices: () => ({ paymentService: failing }) },
    search: { getServices: () => ({ searchService: failing }) },
    auth: { getAuthServices: () => ({ loginService: failing }) },
  }
  const classifyError = (error: unknown) =>
    (error as { statusCode?: number }).statusCode === 503
      ? ('unavailable' as const)
      : undefined

  function integrationsWith(withClassifier: boolean) {
    const packages = (
      ['commerce', 'cms', 'psp', 'search', 'auth'] as const
    ).map((category) => {
      const stub = stubPackage('vendor', category)
      return withClassifier
        ? { ...stub, integration: { ...stub.integration, classifyError } }
        : stub
    })
    return resolveIntegrations(
      {
        demo: false,
        commerce: 'vendor',
        cms: 'vendor',
        psp: 'vendor',
        search: 'vendor',
        auth: 'vendor',
      },
      packages
    )
  }
  const portsOf = (integrations: ResolvedIntegrations) =>
    integrations.all.map((i) => failingPorts[i.integration.descriptor.category])

  function factoryWith(
    withClassifier: boolean,
    breaker?: (installed: InstalledIntegration) => CircuitBreaker
  ) {
    const integrations = integrationsWith(withClassifier)
    return new DataSourceFactory(
      integrations,
      new Map(
        integrations.all.map((i) => [
          i,
          failingPorts[i.integration.descriptor.category],
        ])
      ),
      selectionFor(integrations, undefined),
      new Set(),
      new Map(breaker ? integrations.all.map((i) => [i, breaker(i)]) : [])
    )
  }

  const calls = {
    commerce: (f: DataSourceFactory) => f.getServices().cartService,
    cms: (f: DataSourceFactory) => f.getServices().pageService,
    psp: (f: DataSourceFactory) => f.getServices().paymentService,
    search: (f: DataSourceFactory) => f.getServices().searchService,
    auth: (f: DataSourceFactory) => f.getAuthServices().loginService,
  }

  it.each(Object.entries(calls))(
    "reads a %s failure with the integration's classifier",
    async (_category, service) => {
      const port = service(factoryWith(true)) as unknown as typeof failing

      await expect(port.fail()).rejects.toMatchObject({
        status: 503,
        cause: platformError,
      })
    }
  )

  it.each(Object.entries(calls))(
    'passes a %s failure as thrown when the integration has no classifier',
    async (_category, service) => {
      const port = service(factoryWith(false)) as unknown as typeof failing

      await expect(port.fail()).rejects.toBe(platformError)
    }
  )

  it("counts a classified integration's failures on its breaker: once open, the platform is not reached", async () => {
    const port = factoryWith(
      true,
      () => new CircuitBreaker('cms "vendor"')
    ).getServices().pageService as unknown as typeof failing
    failing.fail.mockClear()

    for (let i = 0; i < BREAKER_FAILURES + 1; i++) {
      await expect(port.fail()).rejects.toMatchObject({ status: 503 })
    }

    expect(failing.fail).toHaveBeenCalledTimes(BREAKER_FAILURES)
  })

  it("factoryFor (the module's useFactory) keeps a classified integration's breaker across requests: once open, the platform is not reached", async () => {
    const integrations = integrationsWith(true)
    const forRequest = factoryFor(integrations)
    const page = () =>
      forRequest(
        selectionFor(integrations, undefined),
        new Set(),
        ...portsOf(integrations)
      ).getServices().pageService as unknown as typeof failing
    failing.fail.mockClear()

    for (let i = 0; i < BREAKER_FAILURES + 1; i++) {
      await expect(page().fail()).rejects.toMatchObject({ status: 503 })
    }

    expect(failing.fail).toHaveBeenCalledTimes(BREAKER_FAILURES)
  })

  it.each([
    ['with', true],
    ['without', false],
  ])(
    'answers 502 for an answer that does not match its schema, %s a classifier, and still asks the platform after BREAKER_FAILURES of them',
    async (_, withClassifier) => {
      const integrations = integrationsWith(withClassifier)
      const { pageService } = factoryFor(integrations)(
        selectionFor(integrations, undefined),
        new Set(),
        ...portsOf(integrations)
      ).getServices()
      const mismatch = new PlatformAnswerError('vendor page.get slug wrong')
      failing.fail.mockClear()

      for (let i = 0; i < BREAKER_FAILURES + 1; i++) {
        failing.fail.mockRejectedValueOnce(mismatch)
        await expect(
          (pageService as unknown as typeof failing).fail()
        ).rejects.toMatchObject({ status: 502, cause: mismatch })
      }

      expect(failing.fail).toHaveBeenCalledTimes(BREAKER_FAILURES + 1)
    }
  )
})

describe('a category whose platform rejected the credentials at start', () => {
  const integrations = resolveIntegrations(allMock, installed)
  const cms = integrations.byCategory.cms[0]!
  const getPage = jest.fn()
  const factory = new DataSourceFactory(
    integrations,
    new Map(
      integrations.all.map((i) => [
        i,
        i === cms
          ? {
              getServices: () => ({
                pageService: { getPage },
                layoutService: {},
              }),
            }
          : ports[i.integration.port as string],
      ])
    ),
    selectionFor(integrations, undefined),
    new Set([cms])
  )

  it('answers 503 naming only the category, without reaching the platform', () => {
    const { pageService } = factory.getServices()
    const call = () =>
      (pageService as unknown as { getPage(): unknown }).getPage()
    expect(call).toThrow(ServiceUnavailableException)
    const thrown = (() => {
      try {
        return call()
      } catch (error) {
        return error
      }
    })()
    expect((thrown as ServiceUnavailableException).getResponse()).toEqual({
      message: 'cms is unavailable',
      code: 'cms-unavailable',
    })
    expect(getPage).not.toHaveBeenCalled()
  })

  it('is reported in capabilities with a fixed reason', () => {
    expect(factory.getCapabilities().unavailable).toEqual({
      cms: 'credentials-rejected',
    })
    expect(factory.isAvailable('cms')).toBe(false)
  })

  it('leaves the other categories serving', () => {
    expect(factory.getServices().cartService).toEqual({ name: 'mock-cart' })
    expect(factory.isAvailable('commerce')).toBe(true)
  })
})
