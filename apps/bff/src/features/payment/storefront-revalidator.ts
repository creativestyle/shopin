import { Inject, Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { setTimeout as sleep } from 'timers/promises'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { OrderResponse } from '@core/contracts/order/order'

const TIMEOUT_MS = 5000
/** As many slugs as the storefront's route takes at once */
const MAX_SLUGS = 100

/**
 * Has the storefront expire its cached product pages of an order's products (its /api/revalidate/products), so a page
 * opened after the order never shows stock from before it. Off without STOREFRONT_REVALIDATE_SECRET or FRONTEND_URL;
 * a call that keeps failing is logged, and those pages refresh within their revalidate window.
 */
@Injectable()
export class StorefrontRevalidator {
  private readonly logger = new Logger(StorefrontRevalidator.name)
  /** Waits before each try: the storefront may be restarting */
  static TRIES_MS = [0, 1000, 5000]

  constructor(
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    private readonly config: ConfigService
  ) {}

  /** Never throws: the order stands whatever the storefront answers. */
  async productsOrdered(order: Pick<OrderResponse, 'id' | 'lineItems'>) {
    const secret = this.config.get<string>('STOREFRONT_REVALIDATE_SECRET')
    const frontend = this.config.get<string>('FRONTEND_URL')
    // The order's slugs are in the request's language
    const slugs = [
      ...new Set(order.lineItems.flatMap((line) => line.productSlug ?? [])),
    ].slice(0, MAX_SLUGS)
    if (!secret || !frontend || slugs.length === 0) {
      return
    }
    const locale = this.languageProvider.getCurrentLanguage()
    let failure: unknown
    for (const wait of StorefrontRevalidator.TRIES_MS) {
      await sleep(wait)
      try {
        const response = await fetch(
          new URL('/api/revalidate/products', frontend),
          {
            method: 'POST',
            headers: {
              'authorization': `Bearer ${secret}`,
              'content-type': 'application/json',
            },
            body: JSON.stringify({ locale, slugs }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
          }
        )
        if (response.ok) {
          return
        }
        failure = `HTTP ${response.status}`
        // Refused for good (a wrong secret, a route not served): trying again changes nothing
        if (response.status < 500 && response.status !== 429) {
          break
        }
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error)
      }
    }
    this.logger.warn(
      { orderId: order.id, slugs, failure },
      'Product pages not revalidated after an order: they refresh within their revalidate window'
    )
  }
}
