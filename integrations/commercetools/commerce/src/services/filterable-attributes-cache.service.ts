import { Injectable, Inject, Logger } from '@nestjs/common'
import type { ProductType } from '@commercetools/platform-sdk'
import type { Client } from '@integrations/commercetools-core'
import { COMMERCETOOLS_CLIENT } from '../client/client.module'
import {
  mapFilterableAttributes,
  type FilterableAttribute,
} from '../mappers/product-collection'
import { PRODUCT_TYPES_FETCH_LIMIT } from '@config/constants'

/** Facets per Product Search request, the price facet included: our own cap, commercetools documents none */
const MAX_FACETS = 50

@Injectable()
export class FilterableAttributesCacheService {
  private readonly logger = new Logger(FilterableAttributesCacheService.name)
  /** The one read every caller shares, cold calls at the same time included; dropped when it fails */
  private cache: Promise<FilterableAttribute[]> | null = null

  constructor(@Inject(COMMERCETOOLS_CLIENT) private readonly client: Client) {}

  getFilterableAttributes(): Promise<FilterableAttribute[]> {
    this.cache ??= this.readFilterableAttributes().catch((error: unknown) => {
      this.cache = null
      throw error
    })
    return this.cache
  }

  private async readFilterableAttributes(): Promise<FilterableAttribute[]> {
    const productTypes: ProductType[] = []
    const limit = PRODUCT_TYPES_FETCH_LIMIT
    let page: ProductType[]
    do {
      const queryArgs = { limit, offset: productTypes.length, sort: 'id asc' }
      page = (await this.client.productTypes().get({ queryArgs }).execute())
        .body.results
      productTypes.push(...page)
    } while (page.length === limit)

    const attributes = mapFilterableAttributes(productTypes)
    const dropped = attributes.splice(MAX_FACETS - 1)
    if (dropped.length) {
      this.logger.warn(
        `Facets limited to ${MAX_FACETS}; not filterable: ${dropped.map((a) => a.name).join(', ')}`
      )
    }
    return attributes
  }
}
