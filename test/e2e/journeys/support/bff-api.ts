/**
 * Calls to the BFF the way the storefront makes them (CSRF token, a demo selection,
 * language), for setting up state a test does not walk through itself and for
 * reading an outcome the storefront does not show.
 */

import { randomUUID } from 'node:crypto'
import {
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import type { FooterResponse } from '@core/contracts/content/layout'
import type { OrdersResponse } from '@core/contracts/order/order'
import {
  CART_ID_COOKIE_PREFIX_GUEST,
  CORRELATION_ID_HEADER,
  LOCALE_CONFIG,
} from '@config/constants'
import { BFF_URL } from '../../config'
import { LOCALE, type Locale } from './i18n'

/** A UUID v4, the form of a BFF correlation id. */
export const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function bffApi(
  request: APIRequestContext,
  selection?: string,
  locale: Locale = LOCALE
) {
  const headers = {
    'accept-language': locale,
    ...(selection && { 'x-integrations': selection }),
  }
  const url = (path: string) => `${BFF_URL}/${path}`

  async function csrfToken(): Promise<string> {
    const res = await request.get(url('csrf/token'), { headers })
    expect(res.ok(), `GET csrf/token: ${res.status()}`).toBe(true)
    return ((await res.json()) as { token: string }).token
  }

  async function get<T>(path: string): Promise<T> {
    const res = await request.get(url(path), { headers })
    expect(res.ok(), `GET ${path}: ${res.status()}`).toBe(true)
    return (await res.json().catch(() => null)) as T
  }

  async function fetchWithCsrf(
    method: 'POST' | 'PUT' | 'DELETE',
    path: string,
    data?: unknown
  ) {
    return request.fetch(url(path), {
      method,
      headers: { ...headers, 'x-csrf-token': await csrfToken() },
      data,
    })
  }

  async function send<T>(
    method: 'POST' | 'PUT' | 'DELETE',
    path: string,
    data?: unknown
  ): Promise<T> {
    const res = await fetchWithCsrf(method, path, data)
    expect(
      res.ok(),
      `${method} ${path}: ${res.status()} ${await res.text()}`
    ).toBe(true)
    return (await res.json().catch(() => ({}))) as T
  }

  return {
    get,
    post: <T>(path: string, data: unknown) => send<T>('POST', path, data),
    put: <T>(path: string, data: unknown) => send<T>('PUT', path, data),
    delete: <T>(path: string, data?: unknown) => send<T>('DELETE', path, data),
    /** Status of a POST, without checking it succeeded: for a request the BFF should refuse. */
    postStatus: async (path: string, data: unknown) =>
      (await fetchWithCsrf('POST', path, data)).status(),
  }
}

/** Signs the session in; a guest's cart and orders join the account. */
export async function signInThroughBff(
  api: ReturnType<typeof bffApi>,
  { email, password }: { email: string; password: string }
) {
  await api.post('auth/login', { email, password })
}

/** The signed-in customer's orders, newest first. */
export async function listOrders(api: ReturnType<typeof bffApi>) {
  return api.get<OrdersResponse>('order')
}

/** Removes every line of the session's cart; returns its id, if it has one. */
export async function emptyCart(api: ReturnType<typeof bffApi>) {
  const cart = await api.get<{
    id: string
    lineItems: { id: string }[]
  } | null>('cart')
  for (const { id } of cart?.lineItems ?? []) {
    await api.delete('cart/items', { lineItemId: id })
  }
  return cart?.id
}

/** Removes every item of the session's wishlist; returns its id, if it has one. */
export async function emptyWishlist(api: ReturnType<typeof bffApi>) {
  const wishlist = await api.get<{
    id: string
    items: { id: string }[]
  } | null>('wishlist')
  for (const { id } of wishlist?.items ?? []) {
    await api.delete('wishlist/items', { lineItemId: id })
  }
  return wishlist?.id
}

/** A plain GET to a BFF route, without a session's CSRF token; `headers` are sent too. */
function plainGet(
  request: APIRequestContext,
  route: string,
  options: { timeout?: number; headers?: Record<string, string> } = {}
) {
  return request.get(`${BFF_URL}/${route}`, {
    headers: { 'accept-language': LOCALE, ...options.headers },
    timeout: options.timeout,
  })
}

/** Status of a plain GET to a BFF route, e.g. bffStatus(request, 'csrf/token'). */
export async function bffStatus(
  request: APIRequestContext,
  route: string,
  options: { timeout?: number } = {}
) {
  return (await plainGet(request, route, options)).status()
}

/** Status and headers (lower-case names) of a plain GET to a BFF route sent with `headers`, such as an Origin. */
export async function bffResponse(
  request: APIRequestContext,
  route: string,
  headers: Record<string, string> = {}
) {
  const res = await plainGet(request, route, { headers })
  return { status: res.status(), headers: res.headers() }
}

/** The session's cart lines by product, variant and quantity, in order (none without a cart). */
async function readCartLines(api: ReturnType<typeof bffApi>) {
  const cart = await api.get<{
    lineItems: { productId: string; variantId?: string; quantity: number }[]
  } | null>('cart')
  return (cart?.lineItems ?? []).map(({ productId, variantId, quantity }) => ({
    productId,
    variantId,
    quantity,
  }))
}

/** The product ids in the session's cart, in order (none without a cart). */
export async function cartProductIds(api: ReturnType<typeof bffApi>) {
  return (await readCartLines(api)).map(({ productId }) => productId)
}

/** The session's cart lines by product, variant and quantity, sorted so carts filled in another order compare equal. */
export async function cartLineItems(api: ReturnType<typeof bffApi>) {
  return (await readCartLines(api)).sort((a, b) =>
    `${a.productId}/${a.variantId}`.localeCompare(
      `${b.productId}/${b.variantId}`
    )
  )
}

/** The id of the product at a product page path (`/p/<slug>`, without the locale prefix), in the api's store. */
export async function readProductId(
  api: ReturnType<typeof bffApi>,
  path: string
) {
  const slug = path.replace(/^\/p\//, '')
  const { product } = await api.get<{ product: { id: string } }>(
    `product/slug/${encodeURIComponent(slug)}/page`
  )
  return product.id
}

/** Sets the stock of the variant a mock stock fixture's page (`/p/<slug>`) shows, through the mock's back office. */
export async function setMockStock(
  api: ReturnType<typeof bffApi>,
  path: string,
  availableQuantity: number
) {
  const slug = new URL(path, 'http://x').pathname.replace(/^\/p\//, '')
  const { product } = await api.get<{ product: { variantId: string } }>(
    `product/slug/${encodeURIComponent(slug)}/page`
  )
  await api.post(`mock-commerce/stock/${encodeURIComponent(slug)}`, {
    variantId: product.variantId,
    availableQuantity,
  })
}

/** Ships an order through the mock's back office: one delivery per address it goes to, each with a tracked parcel. */
export async function shipMockOrder(
  api: ReturnType<typeof bffApi>,
  orderId: string
) {
  await api.post(`mock-commerce/orders/${encodeURIComponent(orderId)}/ship`, {
    deliveries: 1,
  })
}

/** Marks a shipped order delivered today through the mock's back office, so its items can be returned. */
export async function deliverMockOrder(
  api: ReturnType<typeof bffApi>,
  orderId: string
) {
  await api.post(
    `mock-commerce/orders/${encodeURIComponent(orderId)}/deliver`,
    { daysAgo: 0 }
  )
}

/** Status of adding one piece of a product to the session's cart, as a product card does: no variant, the store's first. */
export async function addToCartStatus(
  api: ReturnType<typeof bffApi>,
  productId: string
) {
  return api.postStatus('cart/items', { productId, quantity: 1 })
}

/** Applies a promo code to the session's cart, as the cart page's field does. */
export async function applyDiscountCode(
  api: ReturnType<typeof bffApi>,
  code: string
) {
  await api.post('cart/discount-code', { code })
}

/** The name and storefront path of the newsletter sign-up the CMS footer links to a page of the shop: test data, not a check. */
export async function readNewsletterSignUp(api: ReturnType<typeof bffApi>) {
  const footer = await api.get<FooterResponse | null>('content/footer')
  const signUp = footer?.newsletter?.signUp
  const path = signUp?.url ?? ''
  expect(
    path,
    'the CMS footer links its newsletter sign-up to a page of the shop'
  ).toMatch(/^\/[^/\\]/)
  return { name: signUp?.ariaLabel ?? signUp?.label ?? '', path }
}

/** The token of the latest password reset mail to `email`, from the inbox only mock auth serves. */
export async function readPasswordResetToken(
  request: APIRequestContext,
  email: string
) {
  const { token } = await bffApi(request).get<{ token: string }>(
    `mock-auth/inbox/password-reset?email=${encodeURIComponent(email)}`
  )
  return token
}

/** The guest cart cookie the BFF sets for the run's language (its currency): the cart's plain id. */
const GUEST_CART_COOKIE = `${CART_ID_COOKIE_PREFIX_GUEST}-${LOCALE_CONFIG[LOCALE].currency}`

/** The guest cart cookie's value, as the BFF last set it; undefined without one. */
export async function readGuestCartCookie(context: BrowserContext) {
  const cookies = await context.cookies(BFF_URL)
  return cookies.find(({ name }) => name === GUEST_CART_COOKIE)?.value
}

/** Points the session's guest cart cookie at a cart the backend does not know, as one gone from the store; returns that id. */
export async function outdateGuestCartCookie(context: BrowserContext) {
  const cookies = await context.cookies(BFF_URL)
  const cookie = cookies.find(({ name }) => name === GUEST_CART_COOKIE)
  expect(cookie, `the session's ${GUEST_CART_COOKIE} cookie`).toBeTruthy()
  const unknownCartId = randomUUID()
  await context.addCookies([{ ...cookie!, value: unknownCartId }])
  return unknownCartId
}

/** Reads the correlation id of a BFF answer from browser code on the page's origin, as the storefront's own code would. */
export async function readCorrelationIdInBrowser(page: Page, route: string) {
  return page.evaluate(
    async ({ url, header }) =>
      (await fetch(url, { credentials: 'include' })).headers.get(header),
    { url: `${BFF_URL}/${route}`, header: CORRELATION_ID_HEADER }
  )
}
