import { Injectable, Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import type { IntegrationPackage, Port } from '@core/integration-kit'
import { descriptor } from '../descriptor'
import { PaymentService, onPaymentConfirmed } from './payment.service'
import { MockPspHooksController } from './test-hooks/mock-psp-hooks.controller'

export const MOCK_PSP_SERVICE_PROVIDER = 'MOCK_PSP_SERVICE_PROVIDER'

@Injectable()
export class MockPspServiceProvider implements Port<'psp'> {
  constructor(private readonly paymentService: PaymentService) {}

  getServices() {
    return { paymentService: this.paymentService }
  }
}

@Module({
  imports: [ConfigModule],
  controllers: [MockPspHooksController],
  providers: [
    PaymentService,
    { provide: MOCK_PSP_SERVICE_PROVIDER, useClass: MockPspServiceProvider },
  ],
  exports: [MOCK_PSP_SERVICE_PROVIDER],
})
export class MockPspModule {}

export { descriptor, PaymentService }

export const integration: IntegrationPackage<'psp'> = {
  descriptor,
  module: MockPspModule,
  port: MOCK_PSP_SERVICE_PROVIDER,
  onPaymentConfirmed,
}
