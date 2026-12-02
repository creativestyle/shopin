import type { Category } from '@core/integration-kit'
import { CommerceSearchAdapter } from '../shop/commerce-search.adapter'
import {
  resolveIntegrations,
  selectionFor,
  type InstalledIntegration,
} from '../shop/shop'
import { DataSourceFactory } from './data-source.factory'

function stubPackage(id: string, category: Category): InstalledIntegration {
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
}

function createFactory(config: Record<string, unknown>) {
  const integrations = resolveIntegrations(config, installed)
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

  it('stops at start when the config names an integration setup did not install', () => {
    expect(() =>
      resolveIntegrations({ ...allMock, commerce: 'commercetools' }, installed)
    ).toThrow(
      /run npm run setup\.\n {2}- No commerce integration "commercetools"\. Available for commerce: mock\./
    )
  })
})
