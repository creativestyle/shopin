import type { IntegrationTestData } from './types'

// A fixture code of the mock cart: a fixed 10.00 off
const MOCK_DISCOUNT_CODE = { code: 'SAVE10', discount: () => 1000 }

// Generated from the slug or term; a term starting with zzz finds nothing
export const MOCK_DATA: IntegrationTestData = {
  'en-US': {
    categoryPath: '/c/e2e-journeys',
    searchTerm: 'shirt',
    noMatchTerm: 'zzzqx',
    cmsPagePath: '/about',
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
    cmsPagePath: '/about',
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
