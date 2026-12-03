import type { IntegrationTestData } from './types'

// Catalog of the commercetools project in the root .env; update if it changes.
// Every product there is discounted, and only the V-Plugin Starter Bundle has a
// 30-day lowest price. No product sits in two categories, but a category page
// also lists its subcategories' products: the microphone is on the first page
// of Recording (12 products). The brand attribute is labelled only in `en` and
// `de`, not per region, so the storefront shows its first label, Brand, in both
export const COMMERCETOOLS_DATA: IntegrationTestData = {
  'en-US': {
    categoryPath: '/c/microphones',
    searchTerm: 'Modeling',
    noMatchTerm: 'zzzqx',
    browse: {
      navigationItem: 'Accessories',
      categoryPath: '/c/accessories',
      filter: { facet: 'Brand', option: 'SHOPin' },
      productName: 'SHOPin XLR Microphone Cable',
    },
    discountedProductPath: '/p/shopin-v-plugin-starter-bundle',
    productInTwoCategories: {
      name: 'Creativestyle Modeling Condenser Microphone',
      categoryPaths: ['/c/microphones', '/c/recording'],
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
    // The project's only method for the US
    deliveryMethod: {
      option: 'DHL Standard Delivery (2-3 business days)',
      name: 'US Delivery',
    },
  },
  'de-DE': {
    categoryPath: '/c/microphones',
    searchTerm: 'Modeling',
    noMatchTerm: 'zzzqx',
    browse: {
      navigationItem: 'Zubehör',
      categoryPath: '/c/accessories',
      filter: { facet: 'Brand', option: 'SHOPin' },
      productName: 'SHOPin XLR Mikrofonkabel',
    },
    discountedProductPath: '/p/shopin-v-plugin-starter-bundle',
    productInTwoCategories: {
      name: 'Creativestyle Modeling-Kondensatormikrofon',
      categoryPaths: ['/c/microphones', '/c/recording'],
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
      option: 'DHL Expresslieferung (1 Werktag)',
      name: 'Express Delivery',
    },
  },
}
