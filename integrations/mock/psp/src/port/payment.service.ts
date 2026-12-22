import {
  ConflictException,
  Injectable,
  Inject,
  NotFoundException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { randomUUID } from 'crypto'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import type { ConfirmedPayment } from '@core/contracts/core/data-source-interfaces'
import type {
  PaymentMethodsResponse,
  PaymentResult,
} from '@core/contracts/cart/payment-method'
import {
  DEMO_PAYMENT_PROVIDER,
  PaymentMethodsResponseSchema,
} from '@core/contracts/cart/payment-method'

type Outcome = Exclude<PaymentResult['status'], 'authorized' | 'open'>

const OUTCOMES: readonly Outcome[] = ['paid', 'pending', 'failed', 'cancelled']

/** A pending payment turns paid this long after the shopper chose it: the provider's later confirmation. */
export const PENDING_CONFIRMATION_MS = 3000

interface MockPayment {
  cartId: string
  amount: BasicPriceResponse
  /** None until the shopper returns from the pretend page */
  outcome?: Outcome
}

/** A paid payment the pretend provider gave back: one per payment, however often it was asked. */
export interface MockRefund {
  paymentId: string
  cartId: string
  amount: BasicPriceResponse
  /** The mock only takes payments in full, so it never voids an authorization */
  kind: 'refunded'
}

// The pretend provider's payments, in BFF memory like the rest of the mock
const paymentStore = new Map<string, MockPayment>()
const confirmedListeners = new Set<(paymentId: string) => void>()
/** Its refunds, oldest first: exported for the mock's own tests. */
export const refundRecords: MockRefund[] = []

/** The payment's refunds: none, or the one; for tests (the BFF's boot tests read the instance the app loaded). */
export const refundsOf = (paymentId: string) =>
  refundRecords.filter((refund) => refund.paymentId === paymentId)

/** The BFF's handler for the provider's confirmation (see `onPaymentConfirmed` on the psp port). */
export function onPaymentConfirmed(listener: (paymentId: string) => void) {
  confirmedListeners.add(listener)
}

@Injectable()
export class PaymentService {
  constructor(
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    private readonly configService: ConfigService
  ) {}

  async getPaymentMethods(): Promise<PaymentMethodsResponse> {
    const mockPaymentMethods = [
      {
        id: 'invoice',
        name: 'Invoice',
        localizedDescription: {
          de: 'Rechnung (Zahlung innerhalb von 14 Tagen)',
          en: 'Invoice (Payment within 14 days)',
        },
        method: 'invoice',
        provider: DEMO_PAYMENT_PROVIDER,
        isDefault: true,
      },
      {
        id: 'prepayment',
        name: 'Prepayment',
        localizedDescription: {
          de: 'Vorkasse (Überweisung im Voraus)',
          en: 'Prepayment (Bank transfer in advance)',
        },
        method: 'bank-transfer',
        provider: DEMO_PAYMENT_PROVIDER,
        isDefault: false,
      },
    ]

    return PaymentMethodsResponseSchema.parse({
      paymentMethods: mockPaymentMethods,
    })
  }

  /** A payment at the pretend provider; the link opens its page (`./page`, routed by setup at /demo/payment/<id>). */
  async createPayment(payment: {
    cartId: string
    amount: BasicPriceResponse
  }): Promise<{ paymentId: string; paymentLink: string }> {
    const paymentId = `mock-payment-${randomUUID()}`
    paymentStore.set(paymentId, payment)
    const baseUrl =
      this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000'
    return { paymentId, paymentLink: `${baseUrl}/demo/payment/${paymentId}` }
  }

  /** Closes an undecided payment: its page can no longer pay it. A decided one stays as it is; only a failed one could not pay. */
  async cancelPayment(paymentId: string): Promise<boolean> {
    const payment = paymentStore.get(paymentId)
    if (!payment) {
      throw new NotFoundException(`Payment not found: ${paymentId}`)
    }
    payment.outcome ??= 'cancelled'
    return payment.outcome === 'cancelled' || payment.outcome === 'failed'
  }

  /** Refunds a paid payment once; it reads as paid after, as a provider shows a refunded payment. */
  async cancelOrRefundPayment({
    id,
  }: ConfirmedPayment): Promise<'cancelled' | 'refunded'> {
    const payment = paymentStore.get(id)
    if (!payment) {
      throw new NotFoundException(`Payment not found: ${id}`)
    }
    if (payment.outcome !== 'paid') {
      throw new ConflictException(`Payment not paid: ${id}`)
    }
    if (!refundsOf(id).length) {
      refundRecords.push({
        paymentId: id,
        cartId: payment.cartId,
        amount: payment.amount,
        kind: 'refunded',
      })
    }
    return 'refunded'
  }

  /**
   * The shopper's choice on the pretend page comes back as `result` in the return query and counts once: the first
   * return fixes it, later ones (or a notification) cannot change it. Undecided reads as open.
   */
  async getPaymentResult(
    paymentId: string,
    params?: Record<string, string>
  ): Promise<PaymentResult> {
    const payment = paymentStore.get(paymentId)
    if (!payment) {
      throw new NotFoundException(`Payment not found: ${paymentId}`)
    }
    const chosen = OUTCOMES.find((outcome) => outcome === params?.result)
    if (!payment.outcome && chosen) {
      payment.outcome = chosen
      if (chosen === 'pending') {
        setTimeout(() => {
          payment.outcome = 'paid'
          confirmedListeners.forEach((listener) => listener(paymentId))
        }, PENDING_CONFIRMATION_MS).unref()
      }
    }
    return {
      cartId: payment.cartId,
      amount: payment.amount,
      status: payment.outcome ?? 'open',
    }
  }
}
