import { Controller, Delete, HttpCode, Param, Post } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { assertTestHooksServed } from './mock-order-hooks.controller'
import { removeCustomer } from './remove-customer'

/** A customer deleted or blocked in the back office, for tests; same gating as the order hooks. */
@Controller('mock-commerce/customers')
export class MockCustomerRemovalHooksController {
  constructor(private readonly config: ConfigService) {}

  @Delete(':customerId')
  @HttpCode(204)
  delete(@Param('customerId') customerId: string): void {
    assertTestHooksServed(this.config)
    removeCustomer(customerId, 'deleted')
  }

  @Post(':customerId/block')
  @HttpCode(204)
  block(@Param('customerId') customerId: string): void {
    assertTestHooksServed(this.config)
    removeCustomer(customerId, 'blocked')
  }
}
