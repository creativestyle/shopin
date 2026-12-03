import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { ContextIdFactory, ModuleRef } from '@nestjs/core'
import { SHOP_INTEGRATIONS } from '../../shop/shop'
import { PaymentService } from './payment.service'

/**
 * A psp that confirms payments inside the BFF (the mock) reaches the same settling as the notify route, in a
 * request of its own: no shopper, the shop's default integrations.
 */
@Injectable()
export class PaymentNotifier implements OnModuleInit {
  private readonly logger = new Logger(PaymentNotifier.name)

  constructor(private readonly moduleRef: ModuleRef) {}

  onModuleInit() {
    for (const { integration } of SHOP_INTEGRATIONS.all) {
      integration.onPaymentConfirmed?.(
        (paymentId) => void this.settle(paymentId)
      )
    }
  }

  private async settle(paymentId: string) {
    const contextId = ContextIdFactory.create()
    this.moduleRef.registerRequestByContextId(
      { headers: {}, cookies: {} },
      contextId
    )
    try {
      const payments = await this.moduleRef.resolve(PaymentService, contextId, {
        strict: false,
      })
      await payments.settle(paymentId)
    } catch (error) {
      this.logger.error(
        { paymentId, error },
        'Payment confirmation not settled'
      )
    }
  }
}
