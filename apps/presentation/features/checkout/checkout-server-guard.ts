import { markDegraded } from '@core/logger-config/request-record'
import { redirect } from '@/lib/navigation'
import { getLocale } from 'next-intl/server'
import { cookies } from 'next/headers'
import {
  CART_ID_COOKIE_PREFIX_GUEST,
  CART_ID_COOKIE_PREFIX_LOGGED,
  SESSION_COOKIE_NAME,
  hasLiveAccessToken,
} from '@config/constants'
import {
  createBffFetchWithCookies,
  type RequestCookie,
} from '@/lib/bff/core/bff-fetch-server-with-cookies'
import { isRetryableError } from '@/lib/error-translation-keys'
import { BffUnreachableError } from '@/lib/bff/utils/bff-unreachable-error'
import { getRequestLogger } from '@/lib/logger'
import { requestAuthId } from '@/lib/variant/request-auth'
import { CartService } from '@/features/cart/cart-service'
import type { CartResponse } from '@core/contracts/cart/cart'
import {
  getFirstIncompleteStep,
  isStepComplete,
} from './components/checkout-steps-frame/checkout-step-validation'
import {
  CHECKOUT_STEPS,
  type CheckoutStepId,
} from './components/checkout-steps-frame/checkout-steps-config'

export type { CheckoutStepId } from './components/checkout-steps-frame/checkout-steps-config'

/** Read-only guard: without these cookies the BFF would refresh tokens via Set-Cookie the browser never gets. */
function canResolveCartOnServer(requestCookies: RequestCookie[]): boolean {
  const hasCartId = requestCookies.some(
    ({ name }) =>
      name.startsWith(CART_ID_COOKIE_PREFIX_GUEST) ||
      name.startsWith(CART_ID_COOKIE_PREFIX_LOGGED)
  )
  // A session whose access token still lives: the BFF answers without refreshing
  const session = requestCookies.find(
    ({ name }) => name === SESSION_COOKIE_NAME
  )
  return (
    hasCartId && !!session && hasLiveAccessToken(session.value, requestAuthId())
  )
}

/** Returns the cart, or null when the server cannot resolve it and the client guard decides. */
export async function ensureCheckoutStep(
  currentStepId: CheckoutStepId
): Promise<CartResponse | null> {
  const cart = await getCartOrRedirect()
  if (!cart) {
    return null
  }

  const incompleteStep = getFirstIncompleteStep(cart, currentStepId)
  if (incompleteStep) {
    const locale = await getLocale()
    redirect({ href: incompleteStep.route, locale })
  }

  return cart
}

/** Returns the cart, or null when the server cannot resolve it and the client guard decides. */
export async function ensureCheckoutEntry(): Promise<CartResponse | null> {
  const cart = await getCartOrRedirect()
  if (!cart || !isStepComplete('billing', cart)) {
    return cart
  }

  const locale = await getLocale()

  const firstIncompleteStep = getFirstIncompleteStep(cart)
  if (firstIncompleteStep) {
    redirect({ href: firstIncompleteStep.route, locale })
  }

  const reviewStep = CHECKOUT_STEPS.find((s) => s.id === 'review')
  if (reviewStep) {
    redirect({ href: reviewStep.route, locale })
  }

  return cart
}

async function getCartOrRedirect(): Promise<CartResponse | null> {
  const cookieStore = await cookies()
  const requestCookies = cookieStore.getAll()

  if (!canResolveCartOnServer(requestCookies)) {
    return null
  }

  let cart: CartResponse | null = null
  try {
    const bffFetch = await createBffFetchWithCookies(requestCookies)
    cart = await new CartService(bffFetch).getCart()
  } catch (error) {
    // A down BFF is an outage, not an empty cart: let the error boundary show it
    if (error instanceof BffUnreachableError) {
      throw error
    }
    if (isRetryableError(error)) {
      markDegraded()
    }
    const log = await getRequestLogger()
    log.warn({ err: error }, 'Checkout server guard: cart fetch failed')
  }

  if (!cart || cart.itemCount === 0) {
    const locale = await getLocale()
    redirect({ href: '/cart', locale })
  }

  return cart
}
