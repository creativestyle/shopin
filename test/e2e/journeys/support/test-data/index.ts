/**
 * Test data per integration. Specs find products and orders through the
 * storefront; these files name only what a spec cannot discover there
 * (a category with products, a search term, a CMS page, an address).
 */

import { MIN_SEARCH_QUERY_LENGTH } from '@config/constants'
import { resolveIntegrations } from '../../../stack/integration-choice'
import {
  linkPath,
  LOCALE,
  localePath,
  OTHER_LOCALE,
  type Locale,
} from '../i18n'
import { RUN_ID, workerLabel } from '../run'
import { MOCK_DATA } from './mock'
import { COMMERCETOOLS_DATA } from './commercetools'
import type { IntegrationTestData, LocaleTestData } from './types'

export type { IntegrationTestData } from './types'

export type Address = LocaleTestData['address']

const DATA_BY_COMMERCE: Record<string, IntegrationTestData> = {
  mock: MOCK_DATA,
  commercetools: COMMERCETOOLS_DATA,
}

const commerce = resolveIntegrations().serves.commerce

export const TEST_DATA = DATA_BY_COMMERCE[commerce][LOCALE]

/** Test data of `OTHER_LOCALE`, for a test that switches the language. */
export const OTHER_TEST_DATA = DATA_BY_COMMERCE[commerce][OTHER_LOCALE]

/** Test data of each storefront language, for a test that visits both stores. */
export const LOCALE_TEST_DATA: Record<Locale, LocaleTestData> =
  DATA_BY_COMMERCE[commerce]

const STORE_LOCALES = [LOCALE, OTHER_LOCALE]

/** The store whose test data `is` describes and another whose data `other` does; undefined when no two stores fit. */
function storePair(
  is: (data: LocaleTestData) => boolean,
  other: (data: LocaleTestData) => boolean
): { store: Locale; other: Locale } | undefined {
  const store = STORE_LOCALES.find((locale) => is(LOCALE_TEST_DATA[locale]))
  const second = STORE_LOCALES.find(
    (locale) => locale !== store && other(LOCALE_TEST_DATA[locale])
  )
  return store && second ? { store, other: second } : undefined
}

/** The stores of the store-specific catalog journey, as the test data names them. */
export const STORE_CATALOG = {
  /** A store whose Product Selection leaves out the test data's product, and one that sells it. */
  assortment: storePair(
    (data) => data.storeAssortmentProduct?.sold === false,
    (data) => data.storeAssortmentProduct?.sold === true
  ),
  /** The store with a published tailoring of the test data's product, and one without. */
  tailoring: storePair(
    (data) => Boolean(data.storeTailoredProduct?.tailoring),
    (data) =>
      Boolean(data.storeTailoredProduct) &&
      !data.storeTailoredProduct?.tailoring
  ),
}

/** An address as the storefront prints it, line by line, without its country. */
export const addressLines = (address: Address) => [
  `${address.firstName} ${address.lastName}`,
  `${address.streetName} ${address.streetNumber}`,
  `${address.postalCode} ${address.city}`,
]

/** The test-data address as the storefront prints it, line by line. */
export const ADDRESS_LINES = addressLines(TEST_DATA.address)

/** The test-data address with another street number, for editing a saved address. */
export const EDITED_ADDRESS: Address = {
  ...TEST_DATA.address,
  streetNumber: `${TEST_DATA.address.streetNumber}A`,
}

/** A second shipping address of the store, for a cart sent to two addresses: another name and street number. */
export const SECOND_ADDRESS: Address = {
  ...TEST_DATA.address,
  firstName: 'Second',
  streetNumber: `${TEST_DATA.address.streetNumber}B`,
}

/** A name to give a customer: neither part is one an account starts with. */
export const NEW_CUSTOMER_NAME = { firstName: 'Renamed', lastName: 'Customer' }

/** The shortest start of the search term the search popup answers. */
export const SEARCH_PREFIX = TEST_DATA.searchTerm.slice(
  0,
  MIN_SEARCH_QUERY_LENGTH
)

/** Non-default payment method, as the mock psp (the only payment integration) labels it. */
export const PAYMENT_METHOD = {
  'en-US': 'Prepayment (Bank transfer in advance)',
  'de-DE': 'Vorkasse (Überweisung im Voraus)',
}[LOCALE]

/** Another payment method of the mock payment service: its default. */
export const OTHER_PAYMENT_METHOD = {
  'en-US': 'Invoice (Payment within 14 days)',
  'de-DE': 'Rechnung (Zahlung innerhalb von 14 Tagen)',
}[LOCALE]

/**
 * Links of the teaser showcase the mock CMS serves as the English home page (the German one is its plain default
 * page): a linked image teaser, a tile of a carousel of linked images and a brand tile, each named by its image,
 * title and caption. Undefined on another CMS and in another language.
 */
export const HOME_TEASERS =
  resolveIntegrations().serves.cms === 'mock' && LOCALE === 'en-US'
    ? {
        imageLink: 'New in New in Discover the latest trends.',
        carouselTileLink: 'Summer essentials Summer essentials',
        brandLink: 'Northwind',
      }
    : undefined

/** A promo code no integration knows: the shopper's typo. */
export const INVALID_DISCOUNT_CODE = 'E2E-NO-SUCH-CODE'

/** An e-mail address without its @: the shopper's typo. */
export const INVALID_EMAIL = 'shopper.example.com'

/** A host no site lists, sent as x-forwarded-host the way a client could forge it. */
export const FORGED_HOST = 'evil.example'

/** Checkout steps by their core/i18n id (`checkout.steps.<id>.title`). */
export const CHECKOUT_STEP_PATHS = {
  billing: '/checkout/billing',
  shipping: '/checkout/shipping',
  deliveryMethod: '/checkout/delivery-method',
  payment: '/checkout/payment',
  review: '/checkout/review',
} as const

export type CheckoutStep = keyof typeof CHECKOUT_STEP_PATHS

/** Ids routes only need to carry, never ones a backend must know. */
export const PLACEHOLDER_IDS = {
  payment: 'e2e-smoke',
  order: 'e2e-unknown-order',
  token: 'e2e-token',
}

/** A slug no integration has a product or category at. */
const UNKNOWN_SLUG = 'e2e-no-such-slug'

/** BFF routes a test fails through the fault proxy or reads itself; '' is every route. */
export const BFF_ROUTES = {
  all: '',
  productCollection: 'productCollection',
  product: 'product/slug/',
  paymentReturn: 'payment/return',
  csrfToken: 'csrf/token',
  contentHeader: 'content/header',
  contentFooter: 'content/footer',
  /** A route the BFF does not have: it answers 404. */
  noSuchRoute: 'e2e-no-such-route',
  signIn: 'auth/login',
  signUp: 'auth/register',
  confirmEmail: 'auth/confirm-email',
  forgotPassword: 'auth/forgot-password',
  resetPassword: 'auth/reset-password',
  signOut: 'auth/logout',
}

export const ROUTES = {
  home: localePath('/'),
  cart: localePath('/cart'),
  wishlist: localePath('/wishlist'),
  checkout: localePath('/checkout'),
  signIn: localePath('/sign-in'),
  signUp: localePath('/sign-up'),
  forgotPassword: localePath('/forgot-password'),
  account: localePath('/account'),
  accountOrders: localePath('/account/orders'),
  accountMyData: localePath('/account/my-data'),
  accountAddresses: localePath('/account/my-data/addresses'),
  accountChangePassword: localePath('/account/my-data/change-password'),
  category: localePath(TEST_DATA.categoryPath),
  cmsPage: TEST_DATA.cmsPagePath && localePath(TEST_DATA.cmsPagePath),
  browseCategory: localePath(TEST_DATA.browse.categoryPath),
  discountedProduct: localePath(TEST_DATA.discountedProductPath),
  unknownProduct: localePath(`/p/${UNKNOWN_SLUG}`),
  unknownCategory: localePath(`/c/${UNKNOWN_SLUG}`),
  partlySoldOutProduct:
    TEST_DATA.partlySoldOutProductPath &&
    localePath(TEST_DATA.partlySoldOutProductPath),
  lastUnitProduct:
    TEST_DATA.lastUnitProductPath && localePath(TEST_DATA.lastUnitProductPath),
  severalImagesProduct:
    TEST_DATA.severalImagesProductPath &&
    localePath(TEST_DATA.severalImagesProductPath),
  croppedPreviewProduct:
    TEST_DATA.croppedPreviewProductPath &&
    localePath(TEST_DATA.croppedPreviewProductPath),
  /** Pages of `OTHER_LOCALE`, where a language switch leads. */
  otherLocale: {
    category: localePath(OTHER_TEST_DATA.categoryPath, OTHER_LOCALE),
    cart: localePath('/cart', OTHER_LOCALE),
    localizedProduct: localePath(
      OTHER_TEST_DATA.localizedProduct.path,
      OTHER_LOCALE
    ),
    /** A shared link to that product page; the storefront drops the default language's prefix. */
    localizedProductLink: linkPath(
      OTHER_TEST_DATA.localizedProduct.path,
      OTHER_LOCALE
    ),
  },
  regularProduct:
    TEST_DATA.regularProductPath && localePath(TEST_DATA.regularProductPath),
  multiVariantProduct:
    TEST_DATA.multiVariantProduct &&
    localePath(TEST_DATA.multiVariantProduct.path),
  /** That product at the variant its plain URL shows, as a product card links it. */
  multiVariantProductShown:
    TEST_DATA.multiVariantProduct &&
    `${localePath(TEST_DATA.multiVariantProduct.path)}?variantId=${encodeURIComponent(TEST_DATA.multiVariantProduct.shownVariantId)}`,
  categoriesOfSharedProduct:
    TEST_DATA.productInTwoCategories?.categoryPaths.map((path) =>
      localePath(path)
    ),
  /** With `locale`, a link that names its language, so it opens that store from any session. */
  search: (term: string, locale?: Locale) =>
    `${locale ? linkPath('/search', locale) : localePath('/search')}?q=${encodeURIComponent(term)}`,
  /** The mock psp's pretend provider page (routed by setup) */
  demoPayment: (paymentId: string) =>
    `/demo/payment/${encodeURIComponent(paymentId)}`,
  checkoutStep: (step: CheckoutStep) => localePath(CHECKOUT_STEP_PATHS[step]),
  paymentReturn: (paymentId: string) =>
    `${localePath('/checkout/payment/return')}?paymentId=${encodeURIComponent(paymentId)}`,
  checkoutComplete: localePath('/checkout/complete'),
  /** The demo's provider switcher (demo config only) */
  setup: localePath('/setup'),
  accountOrder: (orderId: string) =>
    localePath(`/account/orders/${encodeURIComponent(orderId)}`),
  resetPassword: localePath('/reset-password'),
  /** Where a password reset mail's link leads. */
  resetPasswordLink: (token: string) =>
    `${localePath('/reset-password')}?token=${encodeURIComponent(token)}`,
  forgotPasswordSuccess: localePath('/forgot-password/success'),
  signUpSuccess: (token: string) =>
    `${localePath('/sign-up/success')}?token=${encodeURIComponent(token)}`,
  verifyEmail: localePath('/sign-up/verify-email'),
  /** Where a confirmation e-mail's link leads. */
  verifyEmailLink: (token: string) =>
    `${localePath('/sign-up/verify-email')}?token=${encodeURIComponent(token)}`,
}

/** The sign-in, sign-up, password and account pages: a shop without sign-in has none of them. */
export const SIGN_IN_ROUTES = [
  ROUTES.signIn,
  ROUTES.signUp,
  ROUTES.signUpSuccess(PLACEHOLDER_IDS.token),
  ROUTES.verifyEmail,
  ROUTES.forgotPassword,
  ROUTES.forgotPasswordSuccess,
  ROUTES.resetPassword,
  ROUTES.account,
  ROUTES.accountOrders,
  ROUTES.accountOrder(PLACEHOLDER_IDS.order),
  ROUTES.accountMyData,
  ROUTES.accountAddresses,
  ROUTES.accountChangePassword,
]

let counter = 0

/** Unique to the run, pass and worker, so no two e-mails ever collide. */
export function uniqueEmail(label = 'shopper') {
  // Both passes of npm run e2e share the run id but restart worker indexes
  const pass = process.env.E2E_FAULT_RUN === '1' ? 'faults-' : ''
  return `e2e+${RUN_ID}-${pass}${workerLabel()}-${label}-${++counter}@example.com`
}

/** A password the storefront accepts, new on every call. */
export function newPassword() {
  return `E2e-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * The demo config's integrations by the name their descriptors declare (not translated: the /setup switcher shows
 * them as declared). Only what the demo e2e specs switch between.
 */
export const DEMO_INTEGRATIONS = {
  commerce: { mock: 'Mock', commercetools: 'commercetools' },
  cms: { mock: 'Mock content', contentful: 'Contentful' },
  auth: { mock: 'Mock sign-in', commercetools: 'commercetools' },
} as const

/**
 * Per category, the first integration the demo config names, as the BFF's capabilities report it. It configures no
 * search.
 */
export const DEMO_DEFAULTS = {
  commerce: 'mock',
  search: null,
  cms: 'mock',
  psp: 'mock',
  auth: 'mock',
} as const

/**
 * Copy of features the shop does not have (loyalty bonus, reserve in store, store locator, the loyalty club),
 * in every storefront language: none of it may show again. Not from core/i18n, whose keys for it are gone.
 */
export const MISSING_FEATURE_COPY = {
  buyBox:
    /loyalty|treuebonus|reserve in store|im store reservieren|store locator/i,
  menuLink: /^(stores|shopinclub|store locator)$/i,
  /** The loyalty club or its conditions in the sign-up terms. */
  signUpTerms: /shopinclub|teilnahmebedingungen/i,
  /** A loyalty bonus or points: no shop can configure a loyalty programme yet. */
  signIn: {
    'en-US':
      /loyalty|\b(?:collect|earn)\s+(?:[\w%-]+\s+){0,2}?(?<!pickup\s)(?:points?|rewards?)\b/i,
    'de-DE':
      /treue|(?<!abhol)punkte\s+sammeln|samm(?:le|eln)\s+(?:\S+\s+){0,3}?\S*(?<!abhol)(?:punkte?|prämien?)\b/i,
  }[LOCALE],
}
