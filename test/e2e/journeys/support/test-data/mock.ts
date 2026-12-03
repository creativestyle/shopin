import type { IntegrationTestData } from './types'

// Generated from the slug or term; a term starting with zzz finds nothing.
// Navigation, catalog and product pages are generated from fixed seeds and
// slugs; the same in both locales. The two product slugs were picked because
// their seeds give a discount and none: recheck them when the mock's price
// generator changes. Each category lists its own products, so no product is in
// two categories
const MOCK_BROWSE = {
  navigationItem: 'Beauty',
  categoryPath: '/c/beauty-0',
  filter: { facet: 'Brand', option: 'Nike' },
  productName: 'Oriental Cotton Computer',
}

export const MOCK_DATA: IntegrationTestData = {
  'en-US': {
    categoryPath: '/c/e2e-journeys',
    searchTerm: 'shirt',
    noMatchTerm: 'zzzqx',
    cmsPagePath: '/about',
    browse: MOCK_BROWSE,
    cartLineShowsProductName: false,
    discountedProductPath: '/p/e2e-discounted-product',
    regularProductPath: '/p/e2e-regular-product',
    address: {
      firstName: 'E2E',
      lastName: 'Shopper',
      streetName: 'Main Street',
      streetNumber: '1',
      postalCode: '10001',
      city: 'New York',
      countryCode: 'US',
    },
    deliveryMethod: {
      option: 'DHL Express Delivery',
      name: 'DHL Express Delivery',
    },
  },
  'de-DE': {
    categoryPath: '/c/e2e-journeys',
    searchTerm: 'hemd',
    noMatchTerm: 'zzzqx',
    cmsPagePath: '/about',
    browse: MOCK_BROWSE,
    cartLineShowsProductName: false,
    discountedProductPath: '/p/e2e-discounted-product',
    regularProductPath: '/p/e2e-regular-product',
    address: {
      firstName: 'E2E',
      lastName: 'Shopper',
      streetName: 'Hauptstraße',
      streetNumber: '1',
      postalCode: '10115',
      city: 'Berlin',
      countryCode: 'DE',
    },
    deliveryMethod: {
      option: 'DHL Expresslieferung',
      name: 'DHL Expresslieferung',
    },
  },
}
