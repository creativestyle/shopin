import type { LinkResponse } from '@core/contracts/core/link'

/** Main navigation entries: one with subcategories, a featured product and a highlighted one. */
export const navigationItems: LinkResponse[] = [
  {
    text: 'Women',
    href: '/c/women',
    children: [
      {
        text: 'Clothing',
        href: '/c/women-clothing',
        children: [{ text: 'Dresses', href: '/c/women-dresses' }],
      },
      { text: 'Shoes', href: '/c/women-shoes' },
    ],
    featuredProduct: {
      id: 'product-1',
      slug: 'shirt',
      name: 'Shirt',
      image: { src: '/shirt.jpg', alt: 'Shirt' },
      price: { regularPriceInCents: 2000, currency: 'EUR', fractionDigits: 2 },
    },
  },
  { text: 'Sale', href: '/c/sale', isHighlighted: true },
]
