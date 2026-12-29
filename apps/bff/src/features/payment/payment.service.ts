import { createHmac, timingSafeEqual } from 'crypto'
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { CartService } from '../cart/cart.service'
import { CartVersionService } from '../cart-id/cart-version.service'
import { OrderService } from '../order/order.service'
import { CookieService } from '../../common/storage/cookie.service'
import { PaymentNotifier } from './payment-notifier'
import { StorefrontRevalidator } from './storefront-revalidator'
import { toPaymentMethods } from './payment-method.mapper'
import { FrontendSafeException } from '../../common/errors/frontend-safe.exception'
import {
  addressesWithoutItems,
  addressesWithoutShippingMethod,
  unassignedQuantities,
} from '@core/contracts/cart/shipping-split'
import {
  KeptRefusalReasonSchema,
  OrderRefusalSchema,
  type CheckoutIncompleteResponse,
  type OrderRefusal,
  type PaymentMethodsResponse,
  type PaymentReturnResponse,
  type SetPaymentMethodRequest,
} from '@core/contracts/cart/payment-method'
import {
  CartVersionConflictError,
  linesAboveStock,
  type CartResponse,
} from '@core/contracts/cart/cart'
import type { OrderResponse } from '@core/contracts/order/order'
import type {
  PaidOrder,
  PaymentAttempt,
} from '@core/contracts/core/data-source-interfaces'

type Settled = {
  status: PaymentReturnResponse['status']
  order?: OrderResponse
  /** Why an unordered payment has no order, if known. */
  refusal?: OrderRefusal
  /** False when an unordered payment is not given back yet and asking again may still give it back. */
  givenBack?: false
}

/** The payment this browser started: the one whose return it may settle. */
const PAYMENT_COOKIE = 'payment-id'
const PAYMENT_COOKIE_MAX_AGE_MS = 24 * 60 * 60 * 1000

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name)

  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    private readonly cartService: CartService,
    private readonly orderService: OrderService,
    private readonly cookieService: CookieService,
    private readonly configService: ConfigService,
    private readonly notifier: PaymentNotifier,
    private readonly revalidator: StorefrontRevalidator,
    // Absent where a test builds the service by hand: no version is then remembered
    @Optional() private readonly cartVersion?: CartVersionService
  ) {}

  /**
   * The cookie's value: its signature, the cart paid for and the payment id, so a browser holds only a payment the
   * BFF gave it, for that cart. The key is derived from the session signing key, used for nothing else.
   */
  private sign(cartId: string, paymentId: string) {
    const secret = this.configService.getOrThrow<string>('JWT_SIGNING_KEY')
    const key = createHmac('sha256', Buffer.from(secret, 'base64'))
      .update('shopin:payment-cookie:v1')
      .digest()
    const payload = `${cartId}.${paymentId}`
    const mac = createHmac('sha256', key).update(payload).digest('base64url')
    return `${mac}.${payload}`
  }

  /** The payment this browser started and its cart, if the cookie carries the BFF's signature. */
  private ownPayment(): { cartId: string; paymentId: string } | undefined {
    const cookie = this.cookieService.getCookie(PAYMENT_COOKIE, true) ?? ''
    const [, cartId = '', ...rest] = cookie.split('.')
    const paymentId = rest.join('.')
    const signed = Buffer.from(this.sign(cartId, paymentId))
    const given = Buffer.from(cookie)
    return cartId &&
      paymentId &&
      signed.length === given.length &&
      timingSafeEqual(signed, given)
      ? { cartId, paymentId }
      : undefined
  }

  async getPaymentMethods(): Promise<PaymentMethodsResponse> {
    return this.offeredMethods(
      await this.cartService.getCart({ withInventory: false })
    )
  }

  /** What the payment integration offers for the cart's billing country and total; nothing without a cart. */
  private async offeredMethods(
    cart: CartResponse | null
  ): Promise<PaymentMethodsResponse> {
    if (!cart) {
      return { paymentMethods: [] }
    }
    const { paymentService } = this.dataSourceFactory.getServices()
    const answer = await paymentService.getPaymentMethods({
      country: cart.billingAddress?.country,
      amount: cart.grandTotal,
    })
    const offered = toPaymentMethods(answer)
    const given = Array.isArray(answer.paymentMethods)
      ? answer.paymentMethods.length
      : 0
    const left = given - offered.paymentMethods.length
    if (left > 0) {
      this.logger.warn({ left }, 'Payment methods left out: unsupported')
    }
    return offered
  }

  async setPaymentMethod(
    request: SetPaymentMethodRequest
  ): Promise<CartResponse> {
    // Data source re-reads the cart via me(), which checks ownership
    const cart = await this.cartService.getCart({ withInventory: false })
    const { paymentMethods } = await this.offeredMethods(cart)
    if (
      !cart ||
      !paymentMethods.some(
        ({ id, provider }) =>
          id === request.paymentMethodId && provider === request.provider
      )
    ) {
      throw new BadRequestException('Payment method is not offered')
    }
    const { cartPaymentService } = this.dataSourceFactory.getServices()
    const updated = await cartPaymentService.setPaymentMethod(cart.id, request)
    this.cartVersion?.remember(updated)
    return updated
  }

  /**
   * A payment the shopper started that may still pay: one the provider has pending, an open one (left without paying)
   * the provider will not close, or one that paid and could not be settled now. A paid one is settled here, as no
   * return or notification may come: its order makes the cart gone (404), and one the cart can't take frees the next.
   */
  private async mayPay({ id, state }: PaymentAttempt): Promise<boolean> {
    if (state === 'refundDue') {
      return false
    }
    const { paymentService } = this.dataSourceFactory.getServices()
    if (state === 'started') {
      const status = await paymentService.getPaymentResult(id).then(
        (result) => result.status,
        (error: unknown) => {
          if (error instanceof NotFoundException) {
            return undefined
          }
          throw error
        }
      )
      if (status === 'open') {
        return !(await paymentService.cancelPayment(id))
      }
      if (status !== 'paid' && status !== 'authorized') {
        return status === 'pending'
      }
    }
    const settled = await this.settle(id).catch((error: unknown) => {
      this.logger.error({ paymentId: id, error }, 'Earlier payment not settled')
      return { status: 'pending' }
    })
    if (settled.status === 'paid') {
      throw new NotFoundException('No cart to pay for')
    }
    return settled.status === 'pending'
  }

  /**
   * A payment for the caller's own cart (from their cookie, never from the request) at its current total, started on
   * the cart. Refused (423) while an earlier payment of the cart may still pay, or another start of it races this
   * one, so a cart is paid once; an open one nobody paid is closed first. A cart already ordered (by the provider's
   * confirmation while the shopper was away) reads as none: 404.
   */
  async initiatePayment(): Promise<{ paymentLink: string }> {
    const cart = await this.cartService.getCart({ withInventory: false })
    if (!cart) {
      throw new NotFoundException('No cart to pay for')
    }
    const { cartPaymentService, paymentService } =
      this.dataSourceFactory.getServices()
    const inProgress = new HttpException(
      'A payment of this cart is in progress',
      HttpStatus.LOCKED
    )
    const attempts = await cartPaymentService.getPaymentAttempts(cart.id)
    for (const attempt of attempts) {
      if (await this.mayPay(attempt)) {
        throw inProgress
      }
    }
    // Only now: no earlier payment can still pay, so the total may change. A code that stopped applying would charge
    // without the discount the shopper expects, or fail the order after payment; it stays on the cart to remove.
    const current = await this.cartService
      .getCart({ withInventory: true, recalculate: true })
      .catch((error: unknown) => {
        // A write raced the recalculation twice: not "order exists" (409), just try again
        throw error instanceof CartVersionConflictError
          ? new HttpException(
              'The cart changed meanwhile',
              HttpStatus.SERVICE_UNAVAILABLE
            )
          : error
      })
    if (!current) {
      throw new NotFoundException('No cart to pay for')
    }
    const stale = current.discountCodes?.find((code) => !code.applied)
    if (stale) {
      throw new FrontendSafeException(stale.reason ?? 'notApplicable')
    }
    // A line above its stock would have its order refused after the shopper paid
    const aboveStock = linesAboveStock(current.lineItems)
    if (aboveStock.size > 0) {
      throw new FrontendSafeException('quantityAboveStock', {
        lineItemIds: [...aboveStock.keys()],
      })
    }
    // A split cart pays only once every item has its address, and every address items and a delivery method
    const unassigned = unassignedQuantities(current)
    if (unassigned.length > 0) {
      throw new FrontendSafeException('unassignedQuantity', {
        lineItemIds: unassigned.map(({ lineItemId }) => lineItemId),
      })
    }
    const empty = addressesWithoutItems(current)
    if (empty.length > 0) {
      throw new FrontendSafeException('emptyAddress', { keys: empty })
    }
    const withoutMethod = addressesWithoutShippingMethod(current)
    if (withoutMethod.length > 0) {
      throw new FrontendSafeException('missingShippingMethod', {
        keys: withoutMethod,
      })
    }
    // An unsplit cart ships to its one address
    const missing: CheckoutIncompleteResponse['details']['missing'] = []
    if (!current.shippingSplit?.length) {
      if (!current.shippingAddress) {
        missing.push('shippingAddress')
      }
      if (!current.shippingInfo) {
        missing.push('shippingMethod')
      }
    }
    if (!current.paymentInfo) {
      missing.push('paymentMethod')
    }
    if (missing.length > 0) {
      throw new FrontendSafeException('checkoutIncomplete', { missing })
    }
    // Offered when chosen, the method may not be for the billing country or total the cart has now
    const { paymentMethods } = await this.offeredMethods(current)
    const chosen = current.paymentInfo
    if (
      !paymentMethods.some(
        ({ id, provider }) =>
          id === chosen?.method && provider === chosen.provider
      )
    ) {
      throw new FrontendSafeException('paymentMethodNotOffered')
    }
    const payment = await paymentService.createPayment({
      cartId: cart.id,
      amount: current.grandTotal,
    })
    try {
      await cartPaymentService.startPayment(cart.id, {
        id: payment.paymentId,
        amount: current.grandTotal,
        after: attempts.at(-1)?.id,
      })
    } catch (error) {
      // A 5xx or no answer may have recorded the attempt: read, never started twice. Recorded: it goes on
      const recorded =
        error instanceof HttpException &&
        error.getStatus() >= 500 &&
        (await cartPaymentService
          .getPaymentAttempts(cart.id)
          .then((now) => now.some(({ id }) => id === payment.paymentId))
          .catch(() => false))
      if (!recorded) {
        // No attempt records this payment, so nothing else would close it
        await paymentService.cancelPayment(payment.paymentId).catch(() => false)
        // Another start of the cart won meanwhile (two tabs): its payment is the one in progress
        throw error instanceof ConflictException ? inProgress : error
      }
    }
    this.notifier.remember(
      payment.paymentId,
      this.dataSourceFactory.getCapabilities().selection
    )
    const options = this.cookieService.createCookieOptions(
      PAYMENT_COOKIE_MAX_AGE_MS,
      {
        httpOnly: true,
        sameSite: 'lax',
      }
    )
    this.cookieService.setCookie(
      PAYMENT_COOKIE,
      this.sign(cart.id, payment.paymentId),
      options,
      true
    )
    return { paymentLink: payment.paymentLink }
  }

  /**
   * The shopper back from the provider: only the browser that started this payment (for its own cart, at initiate)
   * learns its state, while the cart cookie names that cart or none (after the order); another browser, or the next
   * shopper of this one, hears pending and changes nothing, since the payment may well be paid. The
   * payment id comes from the return query or, for a provider that leaves it out, from the cookie. Once paid, the
   * cart cookie is cleared; the payment cookie stays, so a reload shows the same order.
   */
  async returnPayment(
    paymentId: string | undefined,
    params?: Record<string, string>
  ): Promise<PaymentReturnResponse> {
    const own = this.ownPayment()
    // A cart cookie names the cart in use: one other than the payment's is the next shopper of this browser
    const ownCartId = await this.orderService.getOwnCartId()
    if (
      !own ||
      (paymentId && paymentId !== own.paymentId) ||
      (ownCartId && ownCartId !== own.cartId)
    ) {
      this.logger.warn('Payment return from another browser or cart')
      return { status: 'pending' }
    }
    const { status, order, refusal } = await this.settle(own.paymentId, params)
    if (order && ownCartId) {
      await this.orderService.forgetOwnCart()
    }
    return {
      status,
      orderId: order?.id,
      refusal:
        refusal ??
        (status === 'unordered' && ownCartId
          ? await this.stockRefusal()
          : undefined),
    }
  }

  /**
   * The caller's cart lines above their stock, for a payment refused before this return (by the provider's
   * notification): short stock is not kept with the refund mark, but a short line still shows.
   */
  private async stockRefusal(): Promise<OrderRefusal | undefined> {
    const cart = await this.cartService
      .getCart({ withInventory: true })
      .catch(() => null)
    const lines = [...linesAboveStock(cart?.lineItems ?? [])].map(
      ([lineItemId, availableQuantity]) => ({ lineItemId, availableQuantity })
    )
    return lines.length > 0
      ? { reason: 'outOfStock', details: { lines } }
      : undefined
  }

  /**
   * Asks the payment integration for the payment and, when it is paid or authorized, has the commerce integration
   * create the cart's order if the cart's total is still the amount paid (checked and ordered in one step), once:
   * the provider's notification and the shopper's return may come in either order, and both end with the same order.
   * A payment the cart's order does not name (another paid it, or the order was refused) is marked refund due, logged,
   * then cancelled or refunded through the payment integration and recorded as given back: unordered (`givenBack`
   * false while a failure other than a refusal leaves it to give back). A refused mark is logged and rejects with 503,
   * so the provider sends the notification again. `params`: the query of the shopper's return, if it is one.
   */
  async settle(
    paymentId: string,
    params?: Record<string, string>
  ): Promise<Settled> {
    const { paymentService, paidOrderService } =
      this.dataSourceFactory.getServices()
    const result = await paymentService.getPaymentResult(paymentId, params)
    if (result.status === 'pending') {
      return { status: 'pending' }
    }
    if (result.status !== 'paid' && result.status !== 'authorized') {
      return { status: 'failed' }
    }
    const confirmed = {
      id: paymentId,
      amount: result.amount,
      status: result.status,
    }
    const unordered = async (
      reason: string,
      refusal?: OrderRefusal
    ): Promise<Settled> => {
      // Paid with no order: marked for a refund first, so a failed mark is left for the next return or notification.
      // A return and a notification marking at once: the loser's 409 marks once more, which then finds the mark
      const refused = {
        ...confirmed,
        // Kept with the mark: the next return or notification is answered it
        refused: KeptRefusalReasonSchema.safeParse(refusal?.reason).data,
      }
      await paidOrderService
        .markRefundDue(result.cartId, refused)
        .catch((error: unknown) => {
          if (!(error instanceof ConflictException)) {
            throw error
          }
          return paidOrderService.markRefundDue(result.cartId, refused)
        })
        .catch((error: unknown) => {
          if (
            error instanceof HttpException &&
            error.getStatus() >= 400 &&
            error.getStatus() < 500
          ) {
            // Neither ordered nor given back, and asking again won't mark it: an operator needs the ids
            this.logger.error(
              { paymentId, cartId: result.cartId, error },
              'Payment not marked for a refund'
            )
            throw new ServiceUnavailableException(
              'The payment is not marked for a refund yet',
              { cause: error }
            )
          }
          throw error
        })
      // Read once more: a settle of this payment racing the mark may have ordered the cart after all
      const now = await paidOrderService.findOrder(result.cartId)
      if (now?.paymentId === paymentId) {
        this.logger.error(
          { paymentId, cartId: result.cartId },
          'Ordered after its refund-due mark: not given back'
        )
        return ordered(now)
      }
      this.logger.error(
        { paymentId, cartId: result.cartId, amount: result.amount },
        reason
      )
      // Idempotent, so a failure is left for the next return or notification to ask again
      const done = await paymentService
        .cancelOrRefundPayment(confirmed)
        .catch((error: unknown) => {
          this.logger.error(
            { paymentId, cartId: result.cartId, error },
            'Payment not given back'
          )
          // A 4xx is a refusal by the port's definition: asking again would not change it
          return error instanceof HttpException &&
            error.getStatus() >= 400 &&
            error.getStatus() < 500
            ? ('refused' as const)
            : undefined
        })
      if (done === 'cancelled' || done === 'refunded') {
        this.logger.log({ paymentId, done }, 'Payment given back')
        // Recorded on the attempt, so nobody gives it back again by hand; a return and a notification at once: as above
        await paidOrderService
          .markRefunded(result.cartId, confirmed)
          .catch((error: unknown) =>
            error instanceof ConflictException
              ? paidOrderService.markRefunded(result.cartId, confirmed)
              : Promise.reject(error)
          )
          .catch((error: unknown) =>
            this.logger.error(
              { paymentId, cartId: result.cartId, error },
              'Payment given back, not recorded'
            )
          )
      }
      return {
        status: 'unordered',
        refusal: now ? { reason: 'alreadyOrdered' } : refusal,
        ...(!done && { givenBack: false }),
      }
    }
    // The cart's order answers as paid only the payment that paid it; any other payment of it is refunded
    const ordered = async ({
      order,
      paymentId: paidBy,
    }: PaidOrder): Promise<Settled> => {
      if (paidBy !== paymentId) {
        return unordered('Cart already ordered by another payment')
      }
      // On every paid answer, in the background: a lost answer may have kept the order from the storefront
      void this.revalidator.productsOrdered(order)
      return { status: 'paid', order }
    }
    const existing = await paidOrderService.findOrder(result.cartId)
    if (existing) {
      return ordered(existing)
    }
    // Any refusal, a 5xx or no answer asks for the order first: another caller, or the lost call itself, may have
    // ordered the cart. A cart written to between check and order (409), or a first 5xx that made no order, is ordered
    // once more; a second 5xx is left for the next return or notification
    for (let attempt = 1; ; attempt++) {
      let refused = 'Paid amount differs from the cart total'
      let refusal: OrderRefusal | undefined = { reason: 'cartChanged' }
      let retry = false
      let lost: HttpException | undefined
      try {
        const order = await paidOrderService.createOrder(
          result.cartId,
          confirmed
        )
        if (order) {
          return ordered({ order, paymentId })
        }
      } catch (error) {
        if (!(error instanceof HttpException)) {
          throw error
        }
        if (error.getStatus() >= 500) {
          if (attempt > 1) {
            throw error
          }
          lost = error
        }
        retry =
          (lost !== undefined || error instanceof ConflictException) &&
          attempt === 1
        refused = `Order refused: ${error.message}`
        // A conflict with no reason of its own: the cart kept changing
        refusal =
          OrderRefusalSchema.safeParse(error.getResponse()).data ??
          (error instanceof ConflictException ? refusal : undefined)
      }
      const found = await paidOrderService
        .findOrder(result.cartId)
        .catch((readError: unknown) => {
          throw lost ?? readError
        })
      if (found) {
        return ordered(found)
      }
      if (!retry) {
        return unordered(refused, refusal)
      }
    }
  }
}
