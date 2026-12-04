import type { IntegrationTestData } from './types'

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
