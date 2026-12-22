import { Inject, Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { setTimeout as sleep } from 'timers/promises'
import { I18N_CONFIG } from '@config/constants'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { OrderResponse } from '@core/contracts/order/order'

const TIMEOUT_MS = 5000
/** As many products as the storefront's route takes at once */
const MAX_PRODUCTS = 100

/** The slugs of one ordered product the storefront expires: its slug per RFC 5646 locale. */
interface OrderedProductSlugs {
  slugByLocale: Record<string, string>
}

/**
 * Has the storefront expire its cached product pages of an order's products (its /api/revalidate/products), so a page
 * opened after the order never shows stock from before it. Off without STOREFRONT_REVALIDATE_SECRET (the storefront
 * then caches no product page) or FRONTEND_URL. A call that keeps failing is logged: those pages keep the stock from
 * before the order past their revalidate window too, as Next serves a stale entry to the next visit while it reads
 * it again.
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
    if (!secret || !frontend) {
      return
    }
    const products = this.orderedProducts(order)
    if (products.length === 0) {
      return
    }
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
            body: JSON.stringify({ products }),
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
      { orderId: order.id, products, failure },
      'Product pages not revalidated after an order: they show the stock from before it until a visit after their revalidate window has them read again'
    )
  }

  /** Each product once, with its line's slug in every shop locale, else its slug in the order's language. */
  private orderedProducts(
    order: Pick<OrderResponse, 'lineItems'>
  ): OrderedProductSlugs[] {
    const locale = this.languageProvider.getCurrentLanguage()
    const byProduct = new Map<string, OrderedProductSlugs>()
    for (const line of order.lineItems) {
      const slugByLocale = Object.fromEntries(
        Object.entries(line.slugByLocale ?? {}).filter(([each]) =>
          (I18N_CONFIG.supportedLocales as readonly string[]).includes(each)
        )
      )
      if (Object.keys(slugByLocale).length === 0 && line.productSlug) {
        slugByLocale[locale] = line.productSlug
      }
      if (
        Object.keys(slugByLocale).length > 0 &&
        !byProduct.has(line.productId)
      ) {
        byProduct.set(line.productId, { slugByLocale })
      }
    }
    return [...byProduct.values()].slice(0, MAX_PRODUCTS)
  }
}
