import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { wishlistProduct } from '../services/wishlist.service'

const card = {
  id: 'generated-id',
  slug: 'generated-product',
  name: 'Generated Product',
  image: { src: '/images/product-image.png', alt: 'Generated Product' },
  price: {
    regularPriceInCents: 1000,
    currency: 'USD',
    fractionDigits: 2,
  },
  variantId: 'generated-variant',
  variantCount: 4,
}

describe('mock wishlist product', () => {
  it('keeps the requested product and variant as one variant, priced in the currency', () => {
    assert.deepEqual(
      wishlistProduct(
        card,
        { productId: 'product-1', variantId: 'variant-2' },
        'EUR'
      ),
      {
        ...card,
        id: 'product-1',
        variantId: 'variant-2',
        variantCount: undefined,
        price: { ...card.price, currency: 'EUR' },
      }
    )
  })

  it('keeps the first generated variant alone when the request names none', () => {
    const { id, variantId, variantCount } = wishlistProduct(
      card,
      { productId: 'product-1' },
      'USD'
    )
    assert.deepEqual(
      { id, variantId, variantCount },
      {
        id: 'product-1',
        variantId: 'generated-variant',
        variantCount: undefined,
      }
    )
  })
})
