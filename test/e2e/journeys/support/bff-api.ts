/**
 * Calls to the BFF the way the storefront makes them (CSRF token, a demo selection,
 * language), for setting up state a test does not walk through itself and for
 * reading an outcome the storefront does not show.
 */

import { expect, type APIRequestContext } from '@playwright/test'
import type { OrdersResponse } from '@core/contracts/order/order'
import { BFF_URL } from '../../config'
import { LOCALE } from './i18n'
import type { Address } from './test-data'

export function bffApi(request: APIRequestContext, selection?: string) {
  const headers = {
    'accept-language': LOCALE,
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

  async function send<T>(
    method: 'POST' | 'PUT' | 'DELETE',
    path: string,
    data?: unknown
  ): Promise<T> {
    const res = await request.fetch(url(path), {
      method,
      headers: { ...headers, 'x-csrf-token': await csrfToken() },
      data,
    })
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

/** Status of a plain GET to a BFF route, e.g. bffStatus(request, 'csrf/token'). */
export async function bffStatus(
  request: APIRequestContext,
  route: string,
  options: { timeout?: number } = {}
) {
  const res = await request.get(`${BFF_URL}/${route}`, {
    headers: { 'accept-language': LOCALE },
    timeout: options.timeout,
  })
  return res.status()
}

/** The product ids in the session's cart, in order (none without a cart). */
export async function cartProductIds(api: ReturnType<typeof bffApi>) {
  const cart = await api.get<{ lineItems: { productId: string }[] } | null>(
    'cart'
  )
  return (cart?.lineItems ?? []).map(({ productId }) => productId)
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

/** Saves `address` with `email` to the signed-in customer's address book, as no default. */
export async function saveAddress(
  request: APIRequestContext,
  address: Address,
  email: string
) {
  const { countryCode, ...fields } = address
  await bffApi(request).post('customer/me/addresses', {
    ...fields,
    country: countryCode,
    email,
  })
}
