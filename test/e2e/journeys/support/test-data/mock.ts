import type { IntegrationTestData } from './types'

// A fixture code of the mock cart: a fixed 10.00 off
const MOCK_DISCOUNT_CODE = { code: 'SAVE10', discount: () => 1000 }

// Generated from the slug or term; a term starting with zzz finds nothing, a
// product slug starting with zzz names no product.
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

// Without a variant asked for, the mock's product page shows its first generated variant
const MOCK_MULTI_VARIANT_PRODUCT = {
  path: '/p/e2e-regular-product',
  shownVariantId: '1',
}

// The mock names products and slugs alike in every locale
const MOCK_LOCALIZED_PRODUCT = {
  path: '/p/e2e-regular-product',
  name: 'Sleek Wooden Bike',
}

export const MOCK_DATA: IntegrationTestData = {
  'en-US': {
    categoryPath: '/c/e2e-journeys',
    searchTerm: 'shirt',
    noMatchTerm: 'zzzqx',
    // The mock's search catalogue (integrations/mock/commerce) finds the same two products for both
    searchSynonym: { term: 'pants', synonym: 'trousers' },
    cmsPagePath: '/about',
    browse: MOCK_BROWSE,
    cartLineShowsProductName: false,
    wishlistShowsProductName: false,
    discountedProductPath: '/p/e2e-discounted-product',
    regularProductPath: '/p/e2e-regular-product',
    multiVariantProduct: MOCK_MULTI_VARIANT_PRODUCT,
    localizedProduct: MOCK_LOCALIZED_PRODUCT,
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
    discountCode: MOCK_DISCOUNT_CODE,
  },
  'de-DE': {
    categoryPath: '/c/e2e-journeys',
    searchTerm: 'hemd',
    noMatchTerm: 'zzzqx',
    // The mock's search catalogue (integrations/mock/commerce) finds the same two products for both
    searchSynonym: { term: 'hose', synonym: 'beinkleid' },
    cmsPagePath: '/about',
    browse: MOCK_BROWSE,
    cartLineShowsProductName: false,
    wishlistShowsProductName: false,
    discountedProductPath: '/p/e2e-discounted-product',
    regularProductPath: '/p/e2e-regular-product',
    multiVariantProduct: MOCK_MULTI_VARIANT_PRODUCT,
    localizedProduct: MOCK_LOCALIZED_PRODUCT,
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
    discountCode: MOCK_DISCOUNT_CODE,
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
