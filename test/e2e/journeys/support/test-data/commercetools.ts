import type { IntegrationTestData } from './types'

// Catalog of the commercetools project in the root .env; update if it changes
export const COMMERCETOOLS_DATA: IntegrationTestData = {
  'en-US': {
    categoryPath: '/c/microphones',
    searchTerm: 'Modeling',
    noMatchTerm: 'zzzqx',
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
