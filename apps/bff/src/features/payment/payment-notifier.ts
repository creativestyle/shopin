import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { ContextIdFactory, ModuleRef } from '@nestjs/core'
import { INTEGRATIONS_HEADER } from '@config/constants'
import { SHOP_INTEGRATIONS } from '../../shop/shop'
import { PaymentService } from './payment.service'

/**
 * A psp that confirms payments inside the BFF (the mock) reaches the same settling as the notify route, in a
 * request of its own: no shopper, the integrations the payment started under (a demo visitor's choice, else the
 * shop's defaults).
 */
@Injectable()
export class PaymentNotifier implements OnModuleInit {
  private readonly logger = new Logger(PaymentNotifier.name)
  /** Payment id -> the demo selection it started under, if not the defaults; the oldest go past the cap */
  private readonly selections = new Map<string, string>()
  static readonly MAX_SELECTIONS = 10_000

  constructor(private readonly moduleRef: ModuleRef) {}

  onModuleInit() {
    for (const { integration } of SHOP_INTEGRATIONS.all) {
      integration.onPaymentConfirmed?.(
        (paymentId) => void this.settle(paymentId)
      )
    }
  }

  /** `selection`: the request's key, `shop` on the defaults. */
  remember(paymentId: string, selection: string) {
    if (selection !== 'shop') {
      if (this.selections.size >= PaymentNotifier.MAX_SELECTIONS) {
        this.selections.delete(this.selections.keys().next().value!)
      }
      this.selections.set(paymentId, selection)
    }
  }

  private async settle(paymentId: string) {
    const selection = this.selections.get(paymentId)
    const contextId = ContextIdFactory.create()
    this.moduleRef.registerRequestByContextId(
      {
        // The header the demo's readSelection reads (demo/data-source-header-reader)
        headers: selection
          ? { [INTEGRATIONS_HEADER.toLowerCase()]: selection }
          : {},
        cookies: {},
      },
      contextId
    )
    try {
      const payments = await this.moduleRef.resolve(PaymentService, contextId, {
        strict: false,
      })
      await payments.settle(paymentId)
      this.selections.delete(paymentId)
    } catch (error) {
      this.logger.error(
        { paymentId, error },
        'Payment confirmation not settled'
      )
    }
  }
}
