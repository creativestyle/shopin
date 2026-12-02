import { Inject, Injectable, Scope } from '@nestjs/common'
import { REQUEST } from '@nestjs/core'
import { z } from 'zod'
import {
  CART_ID_COOKIE_CONFIG,
  CART_ID_COOKIE_PREFIX_GUEST,
  CART_ID_COOKIE_PREFIX_LOGGED,
  CSRF_TOKEN_COOKIE_NAME,
  CSRF_TOKEN_MAX_AGE_MS,
  WISHLIST_ID_COOKIE_CONFIG,
  WISHLIST_ID_COOKIE_PREFIX_GUEST,
  WISHLIST_ID_COOKIE_PREFIX_LOGGED,
} from '@config/constants'
import { LANGUAGE_TOKEN } from '@core/i18n'
import { resolveCurrencyFromLanguage } from '@core/i18n/currency-utils'
import type { SignedIn } from '@core/integration-kit'

/** Who signed in, with the provider the BFF stamped (the integration that served auth): never a port's word. */
export type Identity = SignedIn & { provider: string }

import { DEFAULT_COOKIE_PATH, SESSION_COOKIE_NAME } from '@config/constants'
import { CookieService } from '../storage/cookie.service'
import { TokenEncryptionService } from '../token-management/token-encryption.service'
import type { LanguageProvider } from '../language/language.provider'
import { currentProviders, keyOf } from '../../data-source/providers'
import { getCartKey, getWishlistKey, scopedName } from './keys'

/** The SHOPin session: who signed in and the customer id linked at each commerce provider. */
export interface SessionState {
  identity?: Identity
  links: Record<string, string>
  /** Signed in at (ms): the absolute lifetime (SESSION_MAX_AGE_MS) counts from it. */
  iat?: number
  /** Last time the identity provider confirmed the identity (ms); re-checked after SESSION_RECHECK_MS. */
  checkedAt?: number
}

const MINUTE = 60 * 1000
/** Idle lifetime: a session not used (re-checked) for this long expires (cookie and token). */
export const SESSION_IDLE_MS = 30 * 24 * 60 * MINUTE
/** How often the identity provider re-confirms a signed-in identity while it is in use. */
export const SESSION_RECHECK_MS = 5 * MINUTE
/** Absolute lifetime: a session signed in longer ago than this is dead, however often it is used. */
export const SESSION_MAX_AGE_MS = 90 * 24 * 60 * MINUTE
/**
 * While the identity provider cannot be reached (network error, 5xx, timeout), a session stays signed in for this
 * long after the provider last confirmed it; each request tries again. A refusal signs out at once.
 */
export const SESSION_REFRESH_GRACE_MS = 60 * MINUTE

const SESSION_AUDIENCE = 'shopin-session'

/** How long a guest may read the order it placed (its confirmation page, a reload of it). */
export const GUEST_ORDER_MS = 60 * 60 * 1000
const guestOrderCookie = (commerce: string) =>
  scopedName('shopin-guest-order', commerce)

/** A cart or wishlist id cookie's sealed content: the id and, for a signed-in shopper, the customer it belongs to. */
interface SealedId {
  id: string
  customer?: string
}
const SealedIdSchema = z.object({
  id: z.string().min(1),
  customer: z.string().optional(),
})
/** The audience a cart or wishlist id is sealed for: its cookie's name (a sealed id fits no other cookie). */
const idAudience = (cookieName: string) => `shopin-id:${cookieName}`

/**
 * This request's session: the cookie it arrived with, read once, or what it has written since (sign-in, sign-out, a
 * new link). The one copy everything in the request reads (SessionService, the session check, the ports'
 * CustomerContext): Set-Cookie reaches the browser only with the response, so a later read must see the write.
 */
const sessionOf = new WeakMap<object, Partial<SessionState>>()

const SessionSchema = z.object({
  identity: z
    .object({
      provider: z.string(),
      subject: z.string(),
      email: z.string(),
      emailVerified: z.boolean(),
      name: z.string().optional(),
    })
    .optional(),
  links: z.record(z.string(), z.string()),
  iat: z.number().optional(),
  checkedAt: z.number().optional(),
})

/**
 * The core session. The only place besides the vault that reads or writes cookies:
 * identity and links, cart and wishlist ids per commerce provider, the CSRF cookie. Features ask this
 * service; they never see a cookie name.
 */
@Injectable({ scope: Scope.REQUEST })
export class SessionService {
  constructor(
    private readonly cookies: CookieService,
    private readonly encryption: TokenEncryptionService,
    @Inject(LANGUAGE_TOKEN) private readonly language: LanguageProvider,
    @Inject(REQUEST) private readonly request: object
  ) {}

  /** This request's commerce provider: it owns the cart, wishlist and customer link this request uses. */
  private get commerce(): string {
    return keyOf(currentProviders().providers.commerce!)
  }

  // ─── identity and links ────────────────────────────────────────────────────────────────────

  async state(): Promise<SessionState> {
    const read = await readSession(this.request, this.encryption)
    // an unreadable cookie (tampered, old key) is dropped
    if (!read.links) {
      this.cookies.clearCookie(SESSION_COOKIE_NAME)
    }
    return { links: {}, ...read }
  }

  private async write(state: SessionState): Promise<void> {
    setRequestSession(this.request, state)
    this.cookies.setCookie(
      SESSION_COOKIE_NAME,
      await sealSession(state, this.encryption),
      this.cookies.createCookieOptions(SESSION_IDLE_MS)
    )
  }

  /**
   * Signs in: a new session (signed in and checked now) with the identity and its link at this request's
   * commerce provider.
   */
  async signIn(identity: Identity, customerId: string): Promise<void> {
    const prior = await this.state()
    const sameIdentity =
      prior.identity?.provider === identity.provider &&
      prior.identity.subject === identity.subject
    const now = Date.now()
    await this.write({
      identity,
      links: {
        ...(sameIdentity ? prior.links : {}),
        [this.commerce]: customerId,
      },
      iat: now,
      checkedAt: now,
    })
  }

  /** The customer this request acts for at its commerce provider; undefined for a guest. */
  async linkedCustomer(): Promise<string | undefined> {
    return (await this.state()).links[this.commerce]
  }

  async identity(): Promise<Identity | undefined> {
    return (await this.state()).identity
  }

  /** Signs out on this device: the session cookie is cleared (the session is stateless; nothing is kept on the server). */
  signOut(): void {
    setRequestSession(this.request, { links: {} })
    this.cookies.clearCookie(SESSION_COOKIE_NAME)
  }

  // ─── the guest's last order (order confirmation) ──────────────────────────────────────────

  /**
   * Remembers the order a guest just placed, for its confirmation page: the only order a guest may read. Encrypted,
   * bound to this commerce provider, short-lived (GUEST_ORDER_MS).
   */
  async setGuestOrder(orderId: string): Promise<void> {
    const name = guestOrderCookie(this.commerce)
    this.cookies.setCookie(
      name,
      await this.encryption.encryptAndSign(
        JSON.stringify({ id: orderId }),
        GUEST_ORDER_MS,
        idAudience(name)
      ),
      this.cookies.createCookieOptions(GUEST_ORDER_MS)
    )
  }

  /** The order this browser placed as a guest within GUEST_ORDER_MS; undefined otherwise. */
  guestOrder(): Promise<string | undefined> {
    return this.openId(guestOrderCookie(this.commerce), true)
  }

  // ─── cart ids, per commerce provider and currency ─────────────────────────────────────────

  private currency(): string {
    return resolveCurrencyFromLanguage(this.language.getCurrentLanguage())
  }

  cartKey(isGuest: boolean): string {
    return getCartKey(this.currency(), isGuest, this.commerce)
  }

  getCartId(isGuest: boolean): Promise<string | undefined> {
    return this.openId(this.cartKey(isGuest), isGuest)
  }

  async setCartId(isGuest: boolean, cartId: string): Promise<void> {
    if (!cartId || cartId.trim() === '') {
      throw new Error('Cart ID cannot be empty')
    }
    await this.sealId(
      this.cartKey(isGuest),
      cartId,
      isGuest,
      CART_ID_COOKIE_CONFIG
    )
  }

  deleteCartId(isGuest: boolean): void {
    this.cookies.clearCookie(this.cartKey(isGuest))
  }

  /** Every cart id of this commerce provider (all currencies); other providers' carts stay. */
  deleteAllCartIds(): void {
    const guest = scopedName(CART_ID_COOKIE_PREFIX_GUEST, this.commerce) + '-'
    const logged = scopedName(CART_ID_COOKIE_PREFIX_LOGGED, this.commerce) + '-'
    for (const key of this.cookies.getAllCookieNames()) {
      if (key.startsWith(guest) || key.startsWith(logged)) {
        this.cookies.clearCookie(key)
      }
    }
  }

  /**
   * Sign-out: the cart (or wishlist) ids of every commerce provider, not only this request's. Sign-out ends the
   * shopper's session at every provider (the vault is cleared whole), so no provider keeps its ids either.
   */
  deleteIdsOfEveryProvider(kind: 'cart' | 'wishlist'): void {
    const prefixes = (
      kind === 'cart'
        ? [CART_ID_COOKIE_PREFIX_GUEST, CART_ID_COOKIE_PREFIX_LOGGED]
        : [WISHLIST_ID_COOKIE_PREFIX_GUEST, WISHLIST_ID_COOKIE_PREFIX_LOGGED]
    ).map((prefix) => scopedName(prefix, ''))
    for (const key of this.cookies.getAllCookieNames()) {
      if (prefixes.some((prefix) => key.startsWith(prefix))) {
        this.cookies.clearCookie(key)
      }
    }
  }

  // ─── wishlist ids, per commerce provider ──────────────────────────────────────────────────

  getWishlistId(isGuest: boolean): Promise<string | undefined> {
    return this.openId(getWishlistKey(isGuest, this.commerce), isGuest)
  }

  async setWishlistId(isGuest: boolean, wishlistId: string): Promise<void> {
    if (!wishlistId || wishlistId.trim() === '') {
      throw new Error('Wishlist ID cannot be empty')
    }
    await this.sealId(
      getWishlistKey(isGuest, this.commerce),
      wishlistId,
      isGuest,
      WISHLIST_ID_COOKIE_CONFIG
    )
  }

  deleteWishlistId(isGuest: boolean): void {
    this.cookies.clearCookie(getWishlistKey(isGuest, this.commerce))
  }

  // ─── sealed ids: a connector never signs a cart or wishlist id ────────────────────────────

  /**
   * Writes a cart or wishlist id encrypted and signed (the session's keys), bound to the cookie's name (provider,
   * currency, guest or customer) and, for a signed-in shopper, to the linked customer. Anyone who learns a
   * platform id still cannot plant it in a browser.
   */
  private async sealId(
    name: string,
    id: string,
    isGuest: boolean,
    config: {
      MAX_AGE: number
      HTTP_ONLY: boolean
      SAME_SITE: 'strict' | 'lax' | 'none'
    }
  ): Promise<void> {
    const maxAge = config.MAX_AGE * 1000
    const sealed: SealedId = {
      id,
      ...(isGuest ? {} : { customer: await this.linkedCustomer() }),
    }
    this.cookies.setCookie(
      name,
      await this.encryption.encryptAndSign(
        JSON.stringify(sealed),
        maxAge,
        idAudience(name)
      ),
      this.cookies.createCookieOptions(maxAge, {
        httpOnly: config.HTTP_ONLY,
        sameSite: config.SAME_SITE,
      })
    )
  }

  /**
   * The id in cookie `name`; undefined (and the cookie dropped) when it is missing, tampered with, expired, sealed
   * for another cookie, or a signed-in shopper's cookie of another customer.
   */
  private async openId(
    name: string,
    isGuest: boolean
  ): Promise<string | undefined> {
    const raw = this.cookies.getCookie(name)
    if (!raw) {
      return undefined
    }
    let sealed: SealedId | undefined
    try {
      const parsed = SealedIdSchema.safeParse(
        JSON.parse(
          await this.encryption.decryptAndVerify(raw, idAudience(name))
        )
      )
      sealed = parsed.success ? parsed.data : undefined
    } catch {
      sealed = undefined
    }
    const owner = isGuest ? undefined : await this.linkedCustomer()
    if (!sealed || sealed.customer !== owner) {
      this.cookies.clearCookie(name)
      return undefined
    }
    return sealed.id
  }

  // ─── CSRF ─────────────────────────────────────────────────────────────────────────────────

  getCsrfToken(): string | undefined {
    return this.cookies.getCookie(CSRF_TOKEN_COOKIE_NAME)
  }

  setCsrfToken(token: string): void {
    this.cookies.setCookie(
      CSRF_TOKEN_COOKIE_NAME,
      token,
      this.cookies.createCookieOptions(CSRF_TOKEN_MAX_AGE_MS)
    )
  }

  clearCsrfToken(): void {
    this.cookies.clearCookie(CSRF_TOKEN_COOKIE_NAME)
  }
}

/** The session as the encrypted cookie value; the token expires with the idle lifetime. */
export function sealSession(
  state: SessionState,
  encryption: TokenEncryptionService
): Promise<string> {
  return encryption.encryptAndSign(
    JSON.stringify(state),
    SESSION_IDLE_MS,
    SESSION_AUDIENCE
  )
}

/** Marks the session this request uses (the session check middleware: re-checked or signed out). */
export function setRequestSession(req: object, state: SessionState): void {
  sessionOf.set(req, state)
}

/** Signs this request's shopper out of the SHOPin session: no link, cookie cleared. */
export function endSession(
  req: object,
  res: { clearCookie?: (name: string, options: object) => void } | undefined
): void {
  setRequestSession(req, { links: {} })
  res?.clearCookie?.(SESSION_COOKIE_NAME, { path: DEFAULT_COOKIE_PATH })
}

/**
 * The session of `req`: what this request has written, else the cookie it arrived with (opened once). An
 * unreadable, tampered or expired cookie reads as `{}` (no links). Used by SessionService, the session check and the
 * ports' CustomerContext accessor.
 */
export async function readSession(
  req: object & { cookies?: Record<string, string> },
  encryption: TokenEncryptionService
): Promise<Partial<SessionState>> {
  const known = sessionOf.get(req)
  if (known) {
    return known
  }
  const read = await readCookie(req, encryption)
  sessionOf.set(req, read)
  return read
}

/** The session cookie of `req`, opened: `{}` when it is unreadable, tampered or past its lifetime. */
async function readCookie(
  req: object & { cookies?: Record<string, string> },
  encryption: TokenEncryptionService
): Promise<Partial<SessionState>> {
  const raw = req.cookies?.[SESSION_COOKIE_NAME]
  if (!raw) {
    return { links: {} }
  }
  try {
    const parsed = SessionSchema.safeParse(
      JSON.parse(await encryption.decryptAndVerify(raw, SESSION_AUDIENCE))
    )
    if (!parsed.success) {
      return {}
    }
    const state = parsed.data as SessionState
    // the absolute lifetime: a signed-in session without its sign-in time, or past the cap, is dead
    if (state.identity && Date.now() - (state.iat ?? 0) > SESSION_MAX_AGE_MS) {
      return {}
    }
    return state
  } catch {
    return {}
  }
}

/** The customer linked at `commerce` in the session of `req` (for the singleton CustomerContext accessor). */
export async function linkedCustomerOf(
  req: { cookies?: Record<string, string> },
  encryption: TokenEncryptionService,
  commerce: string
): Promise<string | undefined> {
  return (await readSession(req, encryption)).links?.[commerce]
}
