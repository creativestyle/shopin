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
    expect(
      wishlistProduct(
        card,
        { productId: 'product-1', variantId: 'variant-2' },
        'EUR'
      )
    ).toEqual({
      ...card,
      id: 'product-1',
      variantId: 'variant-2',
      variantCount: undefined,
      price: { ...card.price, currency: 'EUR' },
    })
  })

  it('keeps the first generated variant alone when the request names none', () => {
    expect(
      wishlistProduct(card, { productId: 'product-1' }, 'USD')
    ).toMatchObject({
      id: 'product-1',
      variantId: 'generated-variant',
      variantCount: undefined,
    })
  })
})
