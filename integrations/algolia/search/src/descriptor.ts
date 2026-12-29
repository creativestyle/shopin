import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'search',
  name: 'Algolia',
  description: 'Product search and suggestions from an Algolia index.',
  env: ['ALGOLIA_APP_ID', 'ALGOLIA_SEARCH_API_KEY', 'ALGOLIA_INDEX_NAME'],
  secrets: ['ALGOLIA_SEARCH_API_KEY'],
  options: {},
  // the index holds commercetools products
  requires: { commerce: 'commercetools' },
})
