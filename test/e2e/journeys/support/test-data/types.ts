import type { Locale } from '../i18n'

export interface LocaleTestData {
  /** A category page that lists products, without the locale prefix. */
  categoryPath: string
  /** A term the search answers with at least one product. */
  searchTerm: string
  /** A term the search answers with no product. */
  noMatchTerm: string
  /** A CMS page, without the locale prefix; undefined when the integration names none. */
  cmsPagePath?: string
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
