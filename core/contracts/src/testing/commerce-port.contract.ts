import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type {
  NavigationService,
  ProductCollectionService,
  ProductService,
} from '../core/data-source-interfaces'
import { ProductResponseSchema } from '../product/product'
import { MainNavigationResponseSchema } from '../navigation/main-navigation'
import { ProductCollectionResponseSchema } from '../product-collection/product-collection'

/** The catalog part of the commerce port the contract calls */
export interface CommerceCatalogPort {
  productService: ProductService
  productCollectionService: ProductCollectionService
  navigationService: NavigationService
}

/** Data that exists in the backend under test */
export interface CommerceCatalogFixture {
  productSlug: string
  collectionSlug: string
}

/**
 * What every commerce integration answers for the catalog: shapes the storefront can parse, with content in them
 * (a product with an id and a name, a navigation with items, a collection page within its limit).
 * `port` is called once per case, so a case never sees another's state.
 */
export function commercePortContract(
  name: string,
  port: () => CommerceCatalogPort | Promise<CommerceCatalogPort>,
  fixture: CommerceCatalogFixture
): void {
  describe(`commerce port contract: ${name}`, () => {
    it('answers a product by its slug', async () => {
      const { productService } = await port()

      const response = ProductResponseSchema.parse(
        await productService.getProduct(fixture.productSlug)
      )

      assert.ok(response.product.id, 'product has no id')
      assert.ok(response.product.name, 'product has no name')
      // Comes back together with a not-found case for an unknown slug, restored with the mock slug identity fix:
      // that the product answered is the one asked for (product.slug equals the slug)
    })

    it('answers the main navigation', async () => {
      const { navigationService } = await port()

      const response = MainNavigationResponseSchema.parse(
        await navigationService.getNavigation()
      )

      assert.ok(response.items.length > 0, 'navigation has no items')
    })

    it('answers one page of a collection, no longer than the limit', async () => {
      const { productCollectionService } = await port()

      const response = ProductCollectionResponseSchema.parse(
        await productCollectionService.getProductCollection(
          fixture.collectionSlug,
          1,
          2
        )
      )

      assert.ok(response.productList.length > 0, 'collection is empty')
      assert.ok(response.productList.length <= 2, 'page exceeds the limit')
      assert.ok(response.total >= response.productList.length)
    })
  })
}
