import { Injectable, Inject, Logger, type OnModuleInit } from '@nestjs/common'
import type { ProductType } from '@commercetools/platform-sdk'
import type { Client } from '@integrations/commercetools-core'
import { COMMERCETOOLS_CLIENT } from '../client/client.module'
import {
  mapFilterableAttributes,
  type FilterableAttribute,
} from '../mappers/product-collection'
import {
  attributesOverIndexLimit,
  MAX_INDEXED_ATTRIBUTES,
} from '../mappers/product-collection-filterable-attributes'
import { PRODUCT_TYPES_FETCH_LIMIT } from '@config/constants'

/** Facets per Product Search request, the price facet included: our own cap, commercetools documents none */
const MAX_FACETS = 50

/** By key, so every project drops the same attributes past MAX_FACETS; types without a key last, in the order read */
function byKey(a: ProductType, b: ProductType): number {
  if (!a.key || !b.key) {
    return Number(!a.key) - Number(!b.key)
  }
  return a.key < b.key ? -1 : Number(a.key > b.key)
}

@Injectable()
export class FilterableAttributesCacheService implements OnModuleInit {
  private readonly logger = new Logger(FilterableAttributesCacheService.name)
  /** The one read every caller shares, cold calls at the same time included; dropped when it fails */
  private cache: Promise<FilterableAttribute[]> | null = null

  constructor(@Inject(COMMERCETOOLS_CLIENT) private readonly client: Client) {}

  /** Reads at start, so its warnings come before a shopper does; not awaited, so the start never waits or fails */
  onModuleInit(): void {
    this.getFilterableAttributes().catch((err: unknown) =>
      this.logger.warn(
        { err },
        'Could not read the product types at start; the next listing or search reads them again'
      )
    )
  }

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
      const queryArgs = { limit, offset: productTypes.length, sort: ['id asc'] }
      page = (await this.client.productTypes().get({ queryArgs }).execute())
        .body.results
      productTypes.push(...page)
    } while (page.length === limit)

    for (const over of attributesOverIndexLimit(productTypes)) {
      this.logger.warn(
        `Product type "${over.productType}" marks ${over.count} ${over.level}-level attributes searchable; commercetools Product Search indexes at most ${MAX_INDEXED_ATTRIBUTES} per ${over.level}`
      )
    }

    productTypes.sort(byKey)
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
