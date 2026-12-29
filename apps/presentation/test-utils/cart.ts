import type { CartResponse } from '@core/contracts/cart/cart'

const price = (cents: number) => ({
  regularPriceInCents: cents,
  currency: 'EUR',
  fractionDigits: 2,
})

/** A cart with two lines, one of them discounted and with variant attributes. */
export const cartWithTwoLines = {
  id: 'cart-1',
  lineItems: [
    {
      id: 'line-1',
      productId: 'product-1',
      productSlug: 'shirt',
      quantity: 1,
      price: price(2000),
      total: price(2000),
      name: 'Shirt',
      imageUrl: '/shirt.jpg',
      attributes: { color: 'Blue', size: 'M' },
      variantAttributes: [
        { name: 'color', label: 'Color', value: 'Blue' },
        { name: 'size', label: 'Size', value: 'M' },
      ],
    },
    {
      id: 'line-2',
      productId: 'product-2',
      productSlug: 'mug',
      quantity: 2,
      price: { ...price(1000), discountedPriceInCents: 800 },
      total: { ...price(2000), discountedPriceInCents: 1600 },
      name: 'Mug',
      imageUrl: '/mug.jpg',
    },
  ],
  subtotal: price(3600),
  grandTotal: price(3600),
  currency: 'EUR',
  itemCount: 3,
} satisfies CartResponse
