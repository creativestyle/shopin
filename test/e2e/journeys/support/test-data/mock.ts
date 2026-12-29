import type { IntegrationTestData } from './types'

// Fixture codes of the mock cart: a fixed 10.00 off the items, 5.00 off the total, 2.00 off shipping
const MOCK_DISCOUNT_CODE = { code: 'SAVE10', discount: () => 1000 }
const MOCK_ORDER_DISCOUNT_CODE = { code: 'ORDER5', discount: () => 500 }
const MOCK_SHIPPING_DISCOUNT_CODE = {
  code: 'SHIP2',
  shippingPrice: (price: number) => Math.max(0, price - 200),
}

// Generated from the slug or term; a term starting with zzz finds nothing, a
// slug the mock does not hold (integrations/mock/commerce README) opens nothing.
// Navigation, catalog and product pages are generated from fixed seeds and
// slugs; the same in both locales. The two product slugs were picked because
// their seeds give a discount and none: recheck them when the mock's price
// generator changes. Only one product is in two categories: the mock's
// PRODUCT_IN_TWO_CATEGORIES (integrations/mock/commerce)
// Its category lists 100 products, several pages
const MOCK_BROWSE = {
  navigationItem: 'Beauty',
  categoryPath: '/c/beauty-0',
  productName: 'Oriental Cotton Computer',
}
// Facets are labelled per language (FACET_LABELS); the toolbar offers the first three: color, size and material
const MOCK_FILTERS = {
  'en-US': {
    filter: { facet: 'Brand', option: 'Nike' },
    dropdownFilter: { facet: 'Size', option: 'M' },
  },
  'de-DE': {
    filter: { facet: 'Marke', option: 'Nike' },
    dropdownFilter: { facet: 'Größe', option: 'M' },
  },
}

// The mock's CURRENCY_PRICES (integrations/mock/commerce): the chair shows 39.00 USD and 45.00 EUR, the lowest price is
// 15.00 USD and 19.00 EUR, and nothing costs 20.00
const MOCK_PRICE_FILTER = {
  categoryPath: '/c/e2e-currency-prices',
  gapPrice: 2000,
}

// Without a variant asked for, the mock's product page shows its first generated variant
const MOCK_MULTI_VARIANT_PRODUCT = {
  path: '/p/e2e-regular-product',
  shownVariantId: '1',
}

// The mock's STOCK_PRODUCTS (integrations/mock/commerce): its default variant 1 has stock, every other one is sold out
const MOCK_PARTLY_SOLD_OUT_PRODUCT_PATH = '/p/e2e-partly-sold-out?variantId=1'
// Its STOCK_PRODUCTS.lastUnit: one unit of its default variant, every other sold out; only one journey changes it
const MOCK_LAST_UNIT_PRODUCT_PATH = '/p/e2e-last-unit'

// The mock names products and slugs alike in every locale
const MOCK_LOCALIZED_PRODUCT = {
  path: '/p/e2e-regular-product',
  name: 'Sleek Wooden Bike',
}

// The mock's store-specific data (integrations/mock/commerce): the de-DE
// store's Product Selection leaves out the bike (STORE_ASSORTMENT), the
// en-US store tailors the chair and each store prices the ball on its own
// (STORE_PRODUCT_DATA). Names are the same in every locale
const MOCK_STORE_ASSORTMENT_PRODUCT = {
  path: '/p/e2e-product-outside-assortment',
  name: 'Electronic Steel Bike',
  categoryPath: '/c/e2e-store-assortment',
  searchTerm: 'steel bike',
}
const MOCK_TAILORED_PRODUCT = {
  path: '/p/e2e-tailored-product',
  categoryPath: '/c/e2e-store-product-data',
}
const MOCK_PRICED_PRODUCT = {
  name: 'Incredible Steel Ball',
  categoryPath: '/c/e2e-store-product-data',
  path: '/p/e2e-store-priced-product',
}

export const MOCK_DATA: IntegrationTestData = {
  'en-US': {
    // The mock's LOCALIZED_CATEGORY (integrations/mock/commerce): its slug differs per locale
    categoryPath: '/c/e2e-journeys',
    searchTerm: 'shirt',
    searchFilter: { facet: 'Size', option: 'M' },
    noMatchTerm: 'zzzqx',
    // The mock's search catalogue (integrations/mock/commerce) finds the same two products for both
    searchSynonym: { term: 'pants', synonym: 'trousers' },
    cmsPagePath: '/about',
    browse: { ...MOCK_BROWSE, ...MOCK_FILTERS['en-US'] },
    priceFilter: { ...MOCK_PRICE_FILTER, exactPrice: 3900 },
    pagedCategoryPath: MOCK_BROWSE.categoryPath,
    cartLineShowsProductName: false,
    wishlistShowsProductName: false,
    discountedProductPath: '/p/e2e-discounted-product',
    regularProductPath: '/p/e2e-regular-product',
    multiVariantProduct: MOCK_MULTI_VARIANT_PRODUCT,
    partlySoldOutProductPath: MOCK_PARTLY_SOLD_OUT_PRODUCT_PATH,
    lastUnitProductPath: MOCK_LAST_UNIT_PRODUCT_PATH,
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
    otherDeliveryMethod: {
      option: 'DHL Standard Delivery',
      name: 'DHL Standard Delivery',
    },
    discountCode: MOCK_DISCOUNT_CODE,
    orderDiscountCode: MOCK_ORDER_DISCOUNT_CODE,
    shippingDiscountCode: MOCK_SHIPPING_DISCOUNT_CODE,
    storeAssortmentProduct: { ...MOCK_STORE_ASSORTMENT_PRODUCT, sold: true },
    storeTailoredProduct: {
      ...MOCK_TAILORED_PRODUCT,
      name: 'Commuter Bike US Edition',
      description:
        'The US store edition of our commuter bike, with fenders and a rear rack for city rides.',
      tailoring: {
        metaTitle: 'Commuter Bike US Edition, only in the US store',
        imageAlt: 'Commuter Bike US Edition with fenders and rear rack',
      },
    },
    storePricedProduct: { ...MOCK_PRICED_PRODUCT, priceInCents: 12900 },
  },
  'de-DE': {
    categoryPath: '/c/e2e-reisen',
    searchTerm: 'hemd',
    searchFilter: { facet: 'Größe', option: 'M' },
    noMatchTerm: 'zzzqx',
    // The mock's search catalogue (integrations/mock/commerce) finds the same two products for both
    searchSynonym: { term: 'hose', synonym: 'beinkleid' },
    cmsPagePath: '/about',
    browse: { ...MOCK_BROWSE, ...MOCK_FILTERS['de-DE'] },
    priceFilter: { ...MOCK_PRICE_FILTER, exactPrice: 4500 },
    pagedCategoryPath: MOCK_BROWSE.categoryPath,
    cartLineShowsProductName: false,
    wishlistShowsProductName: false,
    discountedProductPath: '/p/e2e-discounted-product',
    regularProductPath: '/p/e2e-regular-product',
    multiVariantProduct: MOCK_MULTI_VARIANT_PRODUCT,
    partlySoldOutProductPath: MOCK_PARTLY_SOLD_OUT_PRODUCT_PATH,
    lastUnitProductPath: MOCK_LAST_UNIT_PRODUCT_PATH,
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
    otherDeliveryMethod: {
      option: 'DHL Standardlieferung',
      name: 'DHL Standardlieferung',
    },
    discountCode: MOCK_DISCOUNT_CODE,
    orderDiscountCode: MOCK_ORDER_DISCOUNT_CODE,
    shippingDiscountCode: MOCK_SHIPPING_DISCOUNT_CODE,
    storeAssortmentProduct: { ...MOCK_STORE_ASSORTMENT_PRODUCT, sold: false },
    storeTailoredProduct: {
      ...MOCK_TAILORED_PRODUCT,
      name: 'Soft Steel Chair',
      description:
        'Professional-grade Bacon perfect for großartig training and recreational use',
    },
    storePricedProduct: { ...MOCK_PRICED_PRODUCT, priceInCents: 9900 },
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
