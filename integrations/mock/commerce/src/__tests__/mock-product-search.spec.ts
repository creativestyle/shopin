import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ProductSearchService } from '../services'

// faker is ESM-only, so the stub stops the service where it would start generating products
function createService() {
  const mockApi = {
    getFaker: () => {
      throw new Error('generates products')
    },
  }
  return new ProductSearchService(
    mockApi as never,
    {
      getCurrentLanguage: () => 'en-US',
    } as never
  )
}

describe('mock ProductSearchService', () => {
  for (const query of ['zzz-no-match', 'ZZZ', '  zzzqx ']) {
    it(`finds nothing for the reserved term "${query}"`, async () => {
      assert.deepEqual(await createService().searchProducts({ query }), {
        products: [],
        facets: [],
        total: 0,
      })
    })
  }

  for (const query of ['pizzza', 'shirt']) {
    it(`generates products for "${query}", which does not start with the reserved prefix`, async () => {
      await assert.rejects(createService().searchProducts({ query }), {
        message: /generates products/,
      })
    })
  }
})
