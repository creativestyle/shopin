import type { IntegrationTestData } from './types'

// Generated from the slug or term; a term starting with zzz finds nothing.
// Navigation, catalog and product pages are generated from fixed seeds and
// slugs; the same in both locales. The two product slugs were picked because
// their seeds give a discount and none: recheck them when the mock's price
// generator changes. Only one product is in two categories: the mock's
// PRODUCT_IN_TWO_CATEGORIES (integrations/mock/commerce)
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
    productInTwoCategories: {
      name: 'Sleek Marble Gloves',
      categoryPaths: ['/c/e2e-category-a', '/c/e2e-category-b'],
    },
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
    productInTwoCategories: {
      name: 'Sleek Marble Gloves',
      categoryPaths: ['/c/e2e-category-a', '/c/e2e-category-b'],
    },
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

/** The mock psp's pretend provider page: an imitation of a foreign page, so the same in every locale. */
export const MOCK_PSP_PAGE = {
  heading: 'Demo Payment Provider',
  payNow: 'Pay now',
  payConfirmedLater: 'Pay, confirmed later',
  fail: 'Simulate failed payment',
  cancel: 'Cancel payment',
}
