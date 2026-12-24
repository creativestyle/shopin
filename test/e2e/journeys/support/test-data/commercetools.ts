import type { IntegrationTestData } from './types'

// A code of the project: 10% off the line items (not shipping), any cart, no end date
const CT_DISCOUNT_CODE = {
  code: 'SAVE10',
  // commercetools rounds half to even by default (Cart priceRoundingMode)
  discount: (subtotal: number) => {
    const down = Math.floor(subtotal / 10)
    const rest = subtotal % 10
    return rest > 5 || (rest === 5 && down % 2 === 1) ? down + 1 : down
  },
}

// Project codes, any cart: 5.00 off the total (totalPrice), 2.00 off shipping
const CT_ORDER_DISCOUNT_CODE = { code: 'ORDER5', discount: () => 500 }
// Needs paid shipping: US Delivery is free above $1,000
const CT_SHIPPING_DISCOUNT_CODE = {
  code: 'SHIP2',
  shippingPrice: (price: number) => Math.max(0, price - 200),
}

// Catalog of the commercetools project in the root .env; update if it changes.
// Every product there is discounted, and only the V-Plugin Starter Bundle has a
// 30-day lowest price. Only Microphones has a de-DE slug of its own
// (mikrofone), so the language switch must look it up. No product is assigned
// to two categories, so the two-category test reports as not run until one is.
// The brand attribute is labelled only in `en` and `de`, not per region: the
// storefront shows the language's, Brand and Marke
// The browse journey's product, sold in four cable lengths; without a variant asked for, its page shows the first
const CT_MULTI_VARIANT_PRODUCT = {
  path: '/p/shopin-xlr-microphone-cable',
  shownVariantId: '1',
}

// Accessories lists 14 products, one page, from 8.91 up, two at 26.10 and none at 20.00, in USD and EUR alike
const CT_PRICE_FILTER = {
  categoryPath: '/c/accessories',
  exactPrice: 2610,
  gapPrice: 2000,
}

export const COMMERCETOOLS_DATA: IntegrationTestData = {
  'en-US': {
    categoryPath: '/c/microphones',
    searchTerm: 'Modeling',
    searchFilter: { facet: 'Brand', option: 'Creativestyle' },
    noMatchTerm: 'zzzqx',
    // Only the SHOPin Baby Grand Piano: its search keyword is "boudoir grand" in en-US
    searchSynonym: { term: 'baby', synonym: 'boudoir' },
    browse: {
      navigationItem: 'Accessories',
      categoryPath: '/c/accessories',
      filter: { facet: 'Brand', option: 'SHOPin' },
      dropdownFilter: { facet: 'Brand', option: 'SHOPin' },
      productName: 'SHOPin XLR Microphone Cable',
    },
    priceFilter: CT_PRICE_FILTER,
    cartLineShowsProductName: true,
    wishlistShowsProductName: true,
    discountedProductPath: '/p/shopin-v-plugin-starter-bundle',
    multiVariantProduct: CT_MULTI_VARIANT_PRODUCT,
    localizedProduct: {
      path: '/p/shopin-xlr-microphone-cable',
      name: 'SHOPin XLR Microphone Cable',
    },
    address: {
      firstName: 'E2E',
      lastName: 'Shopper',
      streetName: 'Main Street',
      streetNumber: '1',
      postalCode: '10001',
      city: 'New York',
      countryCode: 'US',
    },
    // The project's only method for the US
    deliveryMethod: {
      option: 'DHL Standard Delivery (2-3 business days)',
      name: 'US Delivery',
    },
    discountCode: CT_DISCOUNT_CODE,
    orderDiscountCode: CT_ORDER_DISCOUNT_CODE,
    shippingDiscountCode: CT_SHIPPING_DISCOUNT_CODE,
  },
  'de-DE': {
    categoryPath: '/c/mikrofone',
    searchTerm: 'Modeling',
    searchFilter: { facet: 'Marke', option: 'Creativestyle' },
    noMatchTerm: 'zzzqx',
    // Only the SHOPin Baby Grand: its search keyword is "Stutzflügel" in de-DE
    searchSynonym: { term: 'baby', synonym: 'stutzflügel' },
    browse: {
      navigationItem: 'Zubehör',
      categoryPath: '/c/accessories',
      filter: { facet: 'Marke', option: 'SHOPin' },
      dropdownFilter: { facet: 'Marke', option: 'SHOPin' },
      productName: 'SHOPin XLR Mikrofonkabel',
    },
    priceFilter: CT_PRICE_FILTER,
    cartLineShowsProductName: true,
    wishlistShowsProductName: true,
    discountedProductPath: '/p/shopin-v-plugin-starter-bundle',
    multiVariantProduct: CT_MULTI_VARIANT_PRODUCT,
    localizedProduct: {
      path: '/p/shopin-xlr-microphone-cable',
      name: 'SHOPin XLR Mikrofonkabel',
    },
    address: {
      firstName: 'E2E',
      lastName: 'Shopper',
      streetName: 'Hauptstraße',
      streetNumber: '1',
      postalCode: '10115',
      city: 'Berlin',
      countryCode: 'DE',
    },
    deliveryMethod: {
      option: 'DHL Expresslieferung (1 Werktag)',
      name: 'Express Delivery',
    },
    discountCode: CT_DISCOUNT_CODE,
    orderDiscountCode: CT_ORDER_DISCOUNT_CODE,
    shippingDiscountCode: CT_SHIPPING_DISCOUNT_CODE,
  },
}
