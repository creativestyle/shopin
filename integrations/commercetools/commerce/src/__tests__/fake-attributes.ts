import type { FilterableAttributesCacheService } from '../services/filterable-attributes-cache.service'

/** The product type cache of a project with nothing to filter by and no sales counts. */
export const noAttributes: Pick<
  FilterableAttributesCacheService,
  keyof FilterableAttributesCacheService
> = {
  getFilterableAttributes: async () => [],
  hasSalesCounts: async () => false,
}
