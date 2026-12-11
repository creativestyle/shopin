import type { Locale } from '../i18n'

export interface LocaleTestData {
  /** A category page that lists products, without the locale prefix; the same category in every locale, at its slug there. */
  categoryPath: string
  /** A term the search answers with at least one product. */
  searchTerm: string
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
    productName: string
  }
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
  /** A product page showing a sold-out variant, without the locale prefix; undefined while the integration reports no variant's availability. */
  soldOutVariantPath?: string
  /** A product assigned to two categories, neither inside the other; undefined while the integration's data has none. */
  productInTwoCategories?: { name: string; categoryPaths: [string, string] }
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
  /** A promo code that applies to any cart, and the discount it gives on a subtotal (amounts in cents). */
  discountCode: { code: string; discount: (subtotal: number) => number }
}

export type IntegrationTestData = Record<Locale, LocaleTestData>
