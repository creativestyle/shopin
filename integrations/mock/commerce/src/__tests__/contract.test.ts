import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { commercePortContract } from '@core/contracts/testing/commerce-port.contract'
import { MockApi } from '../client/client.module'
import { NavigationService } from '../services/navigation.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { ProductService } from '../services/product.service'

const language: LanguageProvider = { getCurrentLanguage: () => 'en-US' }

commercePortContract(
  'mock',
  async () => {
    const mockApi = new MockApi(language, await import('@faker-js/faker'))
    return {
      productService: new ProductService(mockApi, language),
      productCollectionService: new ProductCollectionService(mockApi, language),
      navigationService: new NavigationService(mockApi),
    }
  },
  // the mock answers any slug
  { productSlug: 'any-product', collectionSlug: 'any-collection' }
)
