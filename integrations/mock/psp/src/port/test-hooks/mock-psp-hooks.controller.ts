import { Controller, Get, NotFoundException, Param } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { type MockRefund, refundsOf } from '../payment.service'

/** Set to `true` to serve the mock provider's records to tests: for test stacks only, never a public demo. */
export const MOCK_PSP_TEST_HOOKS = 'MOCK_PSP_TEST_HOOKS'

/** The pretend provider's back office for tests; served only with mock psp and MOCK_PSP_TEST_HOOKS=true. */
@Controller('mock-psp/payments')
export class MockPspHooksController {
  constructor(private readonly config: ConfigService) {}

  // Anyone could read any payment's refunds here, so only the exact value true serves it
  private assertServed(): void {
    if (this.config.get<string>(MOCK_PSP_TEST_HOOKS) !== 'true') {
      throw new NotFoundException()
    }
  }

  /** The payment's refunds: none, or the one however often it was asked for. */
  @Get(':paymentId/refunds')
  refunds(@Param('paymentId') paymentId: string): MockRefund[] {
    this.assertServed()
    return refundsOf(paymentId)
  }
}
