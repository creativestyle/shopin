import type { IntegrationTestData } from './types'

// A code of the project: 10% off the cart total, any cart, no end date
const CT_DISCOUNT_CODE = {
  code: 'SAVE10',
  discount: (subtotal: number) => Math.round(subtotal / 10),
}

// Catalog of the commercetools project in the root .env; update if it changes.
// Every product there is discounted, and only the V-Plugin Starter Bundle has a
// 30-day lowest price. No product is assigned to two categories, so the
// two-category test reports as not run until one is. The brand attribute is
// labelled only in `en` and `de`, not per region, so the storefront shows its
// first label, Brand, in both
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
    cartLineShowsProductName: true,
    discountedProductPath: '/p/shopin-v-plugin-starter-bundle',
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
    discountCode: CT_DISCOUNT_CODE,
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
    cartLineShowsProductName: true,
    discountedProductPath: '/p/shopin-v-plugin-starter-bundle',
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
    discountCode: CT_DISCOUNT_CODE,
  },
}
