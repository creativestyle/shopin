import { randomUUID } from 'crypto'
import { Inject, Injectable, Logger, Scope } from '@nestjs/common'
import { z } from 'zod'
import type { TokenFields } from '@core/contracts/auth/login'
import type { SignInSession } from '@core/contracts/core/data-source-interfaces'
import {
  formatSessionCookie,
  parseSessionCookie,
  REFRESH_TOKEN_MAX_AGE,
  SESSION_COOKIE_NAME,
} from '@config/constants'
import { TokenEncryptionService } from './token-encryption.service'
import { CookieService } from '../storage/cookie.service'
import { SELECTION, type RequestSelection } from '../../shop/shop'
import { SESSION_MAX_LIFETIME, sessionMaxLifetime } from './session-lifetime'

/** One auth integration's provider tokens: only ever inside the encrypted session cookie. */
const VaultSchema = z.object({
  accessToken: z.string().optional(),
  accessExpiresAt: z.number().optional(),
  refreshToken: z.string().optional(),
  isAuthenticated: z.boolean(),
  /** When this sign-in was last written: the size guard drops the least recently used inactive one first */
  usedAt: z.number().default(0),
})

/** The commerce customer linked at sign-in, per commerce integration, and the auth integration it came from. */
const LinkSchema = z.object({ customerId: z.string(), via: z.string() })

/** A sign-in's id and start, which a refresh keeps: what ends it after the maximum lifetime, or by its id */
const SignInSchema = z.object({ id: z.string(), startedAt: z.number() })

const SessionSchema = z.object({
  vault: z.record(z.string(), VaultSchema),
  signIns: z.record(z.string(), SignInSchema).default({}),
  customers: z.record(z.string(), LinkSchema).default({}),
  /** A guest's anonymous id per commerce integration, for a sign-in that is not the platform's own */
  guests: z.record(z.string(), z.string()).default({}),
})

type Session = z.infer<typeof SessionSchema>

const emptySession = (): Session => ({
  vault: {},
  signIns: {},
  customers: {},
  guests: {},
})

/** What a browser keeps per cookie, name, value and attributes together. */
export const SESSION_COOKIE_MAX_BYTES = 4096
// The attributes the BFF sets (Max-Age, Path, Expires, HttpOnly, Secure, SameSite), generously
const COOKIE_ATTRIBUTE_BYTES = 120

/** The token cookies of before the session cookie (refresh tokens lived 200 days): cleared where they are left. */
const OLD_TOKEN_COOKIES = [
  'access_token',
  'refresh_token',
  'access_token-mock',
  'refresh_token-mock',
]
const cookieBytes = (value: string) =>
  Buffer.byteLength(`${SESSION_COOKIE_NAME}=${value}`) + COOKIE_ATTRIBUTE_BYTES

/** Ends one sign-in: its tokens, and the customers it linked. */
function dropSignIn(session: Session, authId: string) {
  delete session.vault[authId]
  delete session.signIns[authId]
  for (const [commerce, link] of Object.entries(session.customers)) {
    if (link.via === authId) {
      delete session.customers[commerce]
    }
  }
}
type Vault = z.infer<typeof VaultSchema>

/**
 * The shopper's session, in one encrypted HttpOnly cookie. Provider tokens are kept per auth integration, so
 * switching integration keeps each one's session.
 */
@Injectable({
  scope: Scope.REQUEST,
})
export class TokenStorageService {
  // The request's integrations: switching to another and back finds each one's entries again
  private readonly authId: string
  private readonly commerceId: string
  private session: Promise<Session> | undefined
  private readonly logger = new Logger(TokenStorageService.name)

  constructor(
    private readonly cookieService: CookieService,
    private readonly tokenEncryptionService: TokenEncryptionService,
    @Inject(SELECTION) { selection }: RequestSelection,
    @Inject(SESSION_MAX_LIFETIME)
    private readonly maxLifetime = sessionMaxLifetime(undefined)
  ) {
    this.authId = selection.auth ?? 'none'
    this.commerceId = selection.commerce!
  }

  /**
   * Read once per request; a missing, tampered or old-format cookie is an empty session, and the active sign-in is
   * gone once past the maximum lifetime (or without a start: from before sign-ins had one).
   */
  private load(): Promise<Session> {
    this.session ??= (async () => {
      for (const name of OLD_TOKEN_COOKIES) {
        if (this.cookieService.getCookie(name) !== undefined) {
          this.cookieService.clearCookie(name)
        }
      }
      const value = this.cookieService.getCookie(SESSION_COOKIE_NAME)
      const parsed = value && parseSessionCookie(value)
      if (!parsed) {
        return emptySession()
      }
      try {
        const session = SessionSchema.parse(
          await this.tokenEncryptionService.decrypt(parsed.encrypted)
        )
        const startedAt = session.signIns[this.authId]?.startedAt ?? 0
        if (
          session.vault[this.authId]?.isAuthenticated &&
          startedAt + this.maxLifetime <= Date.now()
        ) {
          dropSignIn(session, this.authId)
        }
        return session
      } catch (error) {
        // The reason only: the cookie value stays out of the logs
        this.logger.warn(
          `Session cookie cleared: decryption or validation failed (${error instanceof Error ? error.message : 'unknown error'})`
        )
        this.cookieService.clearCookie(SESSION_COOKIE_NAME)
        return emptySession()
      }
    })()
    return this.session
  }

  private async update(
    change: (vault: Vault | undefined) => Omit<Vault, 'usedAt'> | undefined
  ) {
    const session = await this.load()
    const next = change(session.vault[this.authId])
    if (next) {
      session.vault[this.authId] = { ...next, usedAt: Date.now() }
    } else {
      dropSignIn(session, this.authId)
    }
    await this.write(session)
  }

  private async write(session: Session): Promise<void> {
    if (
      !Object.keys(session.vault).length &&
      !Object.keys(session.customers).length &&
      !Object.keys(session.guests).length
    ) {
      this.cookieService.clearCookie(SESSION_COOKIE_NAME)
      return
    }
    let value = await this.cookieValue(session)
    // A cookie over 4 KB is dropped by the browser whole: give up the least recently used other sign-in instead
    while (cookieBytes(value) > SESSION_COOKIE_MAX_BYTES) {
      const [oldest] = Object.entries(session.vault)
        .filter(([authId]) => authId !== this.authId)
        .sort(([, a], [, b]) => a.usedAt - b.usedAt)
      if (!oldest) {
        this.logger.warn(
          `Session cookie over ${SESSION_COOKIE_MAX_BYTES} bytes with the ${this.authId} sign-in alone: browsers may drop it`
        )
        break
      }
      this.logger.warn(
        `Session cookie over ${SESSION_COOKIE_MAX_BYTES} bytes: dropped the ${oldest[0]} sign-in, the least recently used inactive one`
      )
      dropSignIn(session, oldest[0])
      value = await this.cookieValue(session)
    }
    this.cookieService.setCookie(
      SESSION_COOKIE_NAME,
      value,
      this.cookieService.createCookieOptions(REFRESH_TOKEN_MAX_AGE)
    )
  }

  private async cookieValue(session: Session): Promise<string> {
    const encrypted = await this.tokenEncryptionService.encrypt(
      session,
      REFRESH_TOKEN_MAX_AGE
    )
    // The plain expiry in front, and the auth integration it belongs to, are not secret and not trusted: the
    // storefront reads them only to decide whether to call the BFF (a server-side call must not refresh tokens the
    // browser never receives, e.g. after a demo switch to another sign-in). The BFF reads only the encrypted part
    // (load), so changing the prefix changes nothing here.
    const accessExpiresAt = session.vault[this.authId]?.accessExpiresAt ?? 0
    return formatSessionCookie(accessExpiresAt / 1000, this.authId, encrypted)
  }

  /** The active auth integration's tokens, with the access token only while it lives. */
  private async vault(): Promise<Vault | undefined> {
    const vault = (await this.load()).vault[this.authId]
    if (vault?.accessExpiresAt && vault.accessExpiresAt <= Date.now()) {
      return { ...vault, accessToken: undefined }
    }
    return vault
  }

  async setAccessToken(
    accessToken: string,
    expiresIn: number,
    isAuthenticated: boolean
  ): Promise<void> {
    await this.update((vault) => ({
      ...vault,
      accessToken,
      accessExpiresAt: Date.now() + expiresIn * 1000,
      isAuthenticated,
    }))
  }

  async setRefreshToken(refreshToken: string): Promise<void> {
    await this.update((vault) => ({
      isAuthenticated: false,
      ...vault,
      refreshToken,
    }))
  }

  /** A new session: signed in, its lifetime starts now. */
  async setTokens(
    tokens: TokenFields,
    isAuthenticated: boolean
  ): Promise<void> {
    const { signIns } = await this.load()
    if (isAuthenticated) {
      signIns[this.authId] = { id: randomUUID(), startedAt: Date.now() }
    } else {
      delete signIns[this.authId]
    }
    // A failed encryption writes nothing: the session stays as it was
    await this.update(() => ({
      accessToken: tokens.accessToken,
      accessExpiresAt: Date.now() + tokens.expiresIn * 1000,
      refreshToken: tokens.refreshToken,
      isAuthenticated,
    }))
  }

  /** Ends the active auth integration's session; the others stay. */
  clearTokens(): Promise<void> {
    return this.update(() => undefined)
  }

  /** Sign-out: ends the session of every integration. */
  clearAllTokens(): void {
    this.session = Promise.resolve(emptySession())
    this.cookieService.clearCookie(SESSION_COOKIE_NAME)
  }

  /** Links the signed-in customer of the active commerce integration (it is never used with another one). */
  async linkCustomer(customerId: string): Promise<void> {
    const session = await this.load()
    session.customers[this.commerceId] = { customerId, via: this.authId }
    // the guest became this customer
    delete session.guests[this.commerceId]
    await this.write(session)
  }

  /** The customer linked for the active commerce integration, if the active sign-in linked it. */
  async getLinkedCustomerId(): Promise<string | undefined> {
    const link = (await this.load()).customers[this.commerceId]
    return link?.via === this.authId ? link.customerId : undefined
  }

  /** The active sign-in with its linked customer, as the list of ended sessions names it; none for a guest. */
  async getSignIn(): Promise<
    { customerId: string; session: SignInSession } | undefined
  > {
    const signIn = (await this.load()).signIns[this.authId]
    const customerId = await this.getLinkedCustomerId()
    return signIn && customerId
      ? {
          customerId,
          session: {
            ...signIn,
            expiresAt: signIn.startedAt + REFRESH_TOKEN_MAX_AGE,
          },
        }
      : undefined
  }

  /** The guest's anonymous id for the active commerce integration, if any. */
  async getAnonymousId(): Promise<string | undefined> {
    return (await this.load()).guests[this.commerceId]
  }

  /** A guest's anonymous id for the active commerce integration, created on first use. */
  async ensureAnonymousId(): Promise<string> {
    const session = await this.load()
    const existing = session.guests[this.commerceId]
    if (existing) {
      return existing
    }
    const anonymousId = randomUUID()
    session.guests[this.commerceId] = anonymousId
    await this.write(session)
    return anonymousId
  }

  async hasAccessToken(): Promise<boolean> {
    return !!(await this.getAccessToken())
  }

  async getAccessToken(): Promise<string | undefined> {
    return (await this.vault())?.accessToken
  }

  /**
   * Authentication status, kept beside the refresh token so a refresh after the access token expired keeps the
   * customer signed in
   * @returns true if authenticated, false if guest, undefined without a session
   */
  async getAuthStatus(): Promise<boolean | undefined> {
    return (await this.vault())?.isAuthenticated
  }

  async getRefreshToken(): Promise<string | undefined> {
    return (await this.vault())?.refreshToken
  }

  async getTokens(): Promise<{
    accessToken?: string
    refreshToken?: string
  }> {
    const vault = await this.vault()
    return {
      accessToken: vault?.accessToken,
      refreshToken: vault?.refreshToken,
    }
  }
}
