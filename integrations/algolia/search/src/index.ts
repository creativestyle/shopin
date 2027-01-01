import type { IntegrationPackage } from '@core/integration-kit'
import { descriptor } from './descriptor'
import { AlgoliaApiModule } from './algolia-api.module'
import { classifyAlgoliaError } from './errors'
import { AlgoliaCredentialsCheck } from './algolia-service-provider'

export {
  type AlgoliaClientConfig,
  type AlgoliaClient,
  type SearchResponse,
  createAlgoliaClient,
} from './create-algolia-client'

export { AlgoliaApiModule } from './algolia-api.module'
export { AlgoliaServiceProviderImpl } from './algolia-service-provider'
export type { AlgoliaServiceProvider } from './interfaces'

export { AlgoliaSearchService } from './algolia-search.service'

export type { AlgoliaProductHit, AttributeMetadata } from './schemas'

export { mapAlgoliaHitToProduct } from './mappers/algolia-hit-to-product'

export { mapAlgoliaFacets, mergeAlgoliaFacets } from './mappers/algolia-facets'

export {
  algoliaPriceMoney,
  mapAlgoliaPriceRange,
} from './mappers/algolia-price-range'

export {
  inferDisplayType,
  extractColorHex,
  stripColorSuffix,
} from './mappers/algolia-facet-utils'

export {
  type AlgoliaFieldNames,
  buildAlgoliaFieldNames,
  buildFacetAttributeNames,
  buildAlgoliaFacetFilters,
  buildAlgoliaNumericFilters,
} from './mappers/algolia-query-utils'

export { descriptor }

export const integration: IntegrationPackage<'search'> = {
  descriptor,
  module: AlgoliaApiModule,
  port: 'ALGOLIA_SERVICE_PROVIDER',
  classifyError: classifyAlgoliaError,
  credentialsCheck: AlgoliaCredentialsCheck,
}
