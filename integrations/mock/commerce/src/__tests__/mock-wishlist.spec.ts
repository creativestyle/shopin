import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { NotFoundException } from '@nestjs/common'
import { WishlistService, wishlistProduct } from '../services/wishlist.service'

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

describe('mock wishlist', () => {
  /** A service with one new, empty wishlist */
  async function emptyWishlist() {
    const { faker } = await import('@faker-js/faker')
    const service = new WishlistService(
      { getFaker: () => faker } as never,
      { getCurrentLanguage: () => 'en-US' } as never,
      { setContext: () => {}, info: () => {}, warn: () => {} } as never
    )
    return { service, id: (await service.getOrCreateWishlist()).id }
  }

  it('adds several items in one call, after the ones on the list and in the order given', async () => {
    const { service, id } = await emptyWishlist()
    await service.addToWishlist(id, { productId: 'product-1' })

    const added = await service.addItemsToWishlist(id, [
      { productId: 'product-2', variantId: 'variant-2' },
      { productId: 'product-3' },
    ])

    assert.deepEqual(
      added.items.map(({ product }) => product.id),
      ['product-1', 'product-2', 'product-3']
    )
    assert.equal(added.items[1]?.product.variantId, 'variant-2')
    assert.equal(added.itemCount, 3)
    assert.equal(new Set(added.items.map((item) => item.id)).size, 3)
    assert.deepEqual(await service.getWishlist(id), added)
  })

  it('refuses several items for a wishlist it does not hold', async () => {
    const { service } = await emptyWishlist()

    await assert.rejects(
      service.addItemsToWishlist('gone', [{ productId: 'product-1' }]),
      NotFoundException
    )
  })
})
