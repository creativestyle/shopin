import type { Locale } from '../i18n'

export interface LocaleTestData {
  /** A category page that lists products, without the locale prefix; the same category in every locale, at its slug there. */
  categoryPath: string
  /** A term the search answers with at least one product. */
  searchTerm: string
  /** A facet the search for `searchTerm` offers as a toolbar dropdown on desktop and one of its options, by their labels. */
  searchFilter: { facet: string; option: string }
  /** A term the search answers with no product. */
  noMatchTerm: string
  /** A search term and a synonym of it the search finds the same products for; undefined when the integration's data has none. */
  searchSynonym?: { term: string; synonym: string }
  /** A CMS page, without the locale prefix; undefined when the integration names none. */
  cmsPagePath?: string
  /** The browse-to-cart journey: a main-navigation entry with subcategories, a filter on its category page, and a product it then lists with more than one variant. */
  browse: {
    navigationItem: string
    /** Where the navigation entry leads, without the locale prefix. */
    categoryPath: string
    /** Labels as the filter drawer shows them. */
    filter: { facet: string; option: string }
    /** A facet the toolbar offers as a dropdown on desktop and one of its options, by their labels. */
    dropdownFilter: { facet: string; option: string }
    productName: string
  }
  /** A category listing more than one page of products, without the locale prefix; undefined when the integration's data has none. */
  pagedCategoryPath?: string
  /** A category whose few products have known prices, in cents: one that some products cost exactly, and one between two prices that none costs. Undefined when the integration's data has none. */
  priceFilter?: { categoryPath: string; exactPrice: number; gapPrice: number }
  /** Whether the cart names a line after its product; the mock names every line `Mock Product <id>`. */
  cartLineShowsProductName: boolean
  /** Whether the wishlist names an item after its product; the mock makes up a product from the item's id. */
  wishlistShowsProductName: boolean
  /** A product page with a discount and a lowest price of the last 30 days, without the locale prefix. */
  discountedProductPath: string
  /** A product page, without the locale prefix, and the product's name; the same product in every locale, at its slug and name there. */
  localizedProduct: { path: string; name: string }
  /** A product page without a discount; undefined when every product of the integration is discounted. */
  regularProductPath?: string
  /** A product with several variants, opened by its plain URL (no variant asked for), and the variant that page shows; undefined while the integration's data has none. */
  multiVariantProduct?: { path: string; shownVariantId: string }
  /** A product page showing a variant in stock whose every other option leads to a sold-out variant, without the locale prefix; undefined while the integration's data has none. */
  partlySoldOutProductPath?: string
  /** A product page whose shown variant has one unit left and every other none, a stock the run may set (the mock's stock hook), without the locale prefix; undefined while the integration's data has none. */
  lastUnitProductPath?: string
  /** A product assigned to two categories, neither inside the other; undefined while the integration's data has none. */
  productInTwoCategories?: { name: string; categoryPaths: [string, string] }
  /** A product a Product Selection of one store leaves out, as this store shows it: `sold` says whether this store sells it; where it does, `categoryPath` lists it and `searchTerm` finds it. Undefined when the integration's data has none. */
  storeAssortmentProduct?: {
    path: string
    name: string
    categoryPath: string
    searchTerm: string
    sold: boolean
  }
  /** A product one store tailors, as this store shows it: its page, a category listing it, its name and description; `tailoring` is set in the store with a published tailoring of it. Undefined when the integration's data has none. */
  storeTailoredProduct?: {
    path: string
    categoryPath: string
    name: string
    description: string
    /** What only the tailoring sets: the page title's meta title, and the alt text of an image it adds. */
    tailoring?: { metaTitle: string; imageAlt: string }
  }
  /** A product the stores price differently: its name, a category listing it, its page and this store's price in minor units of its currency. Undefined when the integration's data has none. */
  storePricedProduct?: {
    name: string
    categoryPath: string
    path: string
    priceInCents: number
  }
  /** A shippable address of the store (its country is offered for delivery). */
  address: {
    firstName: string
    lastName: string
    streetName: string
    streetNumber: string
    postalCode: string
    city: string
    countryCode: string
  }
  /** A delivery method for that address: `option` as the delivery step lists it, `name` as the order shows it. */
  deliveryMethod: { option: string; name: string }
  /** Another delivery method for that address, as `deliveryMethod`; undefined when the integration offers only one. */
  otherDeliveryMethod?: { option: string; name: string }
  /** A promo code that applies to any cart, and the discount it gives on a subtotal (amounts in cents). */
  discountCode: { code: string; discount: (subtotal: number) => number }
  /** A promo code off the cart total, items and shipping together, and the discount it gives on a subtotal (in cents). */
  orderDiscountCode: { code: string; discount: (subtotal: number) => number }
  /** A promo code off shipping, and the shipping price it leaves of the delivery method's (in cents). */
  shippingDiscountCode: {
    code: string
    shippingPrice: (price: number) => number
  }
}

export type IntegrationTestData = Record<Locale, LocaleTestData>
