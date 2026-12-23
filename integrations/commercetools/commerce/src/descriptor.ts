import { defineIntegration } from '@core/integration-kit'

/** The token the commerce port is provided under. */
export const PORT = 'COMMERCETOOLS_SERVICE_PROVIDER'

export const descriptor = defineIntegration({
  category: 'commerce',
  name: 'commercetools',
  description:
    'Catalog, cart, checkout, customers and orders from a commercetools project.',
  env: [
    'COMMERCETOOLS_PROJECT_KEY',
    'COMMERCETOOLS_CLIENT_ID',
    'COMMERCETOOLS_CLIENT_SECRET',
    'COMMERCETOOLS_API_URL',
    'COMMERCETOOLS_AUTH_URL',
  ],
  optionalEnv: ['COMMERCETOOLS_STORE_KEYS'],
  secrets: ['COMMERCETOOLS_CLIENT_SECRET'],
  options: {
    storeKeys: {
      description:
        "The commercetools Store per language, e.g. { 'en-US': 'us-store' }. Every language needs one, from here or COMMERCETOOLS_STORE_KEYS.",
      required: true,
      env: 'COMMERCETOOLS_STORE_KEYS',
    },
    shippingMode: {
      description:
        "The shipping mode of new carts: 'Multiple' lets a cart ship to several addresses, each with its own delivery method (adding or removing a method uses the shop's API client, which needs the manage_orders scope); 'Single' ships each cart to one address. A cart keeps the mode it was created with.",
      default: 'Multiple',
    },
    inventoryMode: {
      description:
        "The inventory mode of new carts: 'ReserveOnOrder' checks and deducts stock when the order is created, so an order for more than the available stock is refused; 'TrackOnly' deducts it without checking; 'None' leaves stock alone. A cart keeps the mode it was created with.",
      default: 'ReserveOnOrder',
    },
    bestSellingDays: {
      description:
        'Offers the best-selling sort on category listings, by the units sold in this many days (1 to 365), counted from order messages and a scheduled reconciliation against orders (see the README). Left out, the sort is not offered.',
    },
  },
  // The demo project's stores
  demo: { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } },
})
