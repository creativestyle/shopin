import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { getCustomer, saveCustomer } from '@integrations/mock-core'
import { assertTestHooksServed } from './mock-order-hooks.controller'

/** Customer groups for tests, which only the back office assigns; same gating as the order hooks. */
@Controller('mock-commerce/customers')
export class MockCustomerHooksController {
  constructor(private readonly config: ConfigService) {}

  /** Replaces the customer's groups; an empty list takes them out of every group. */
  @Post(':customerId/groups')
  @HttpCode(204)
  setGroups(
    @Param('customerId') customerId: string,
    @Body() body?: { customerGroupIds?: unknown }
  ): void {
    assertTestHooksServed(this.config)
    const customer = getCustomer(customerId)
    if (!customer) {
      throw new NotFoundException(`No customer: ${customerId}`)
    }
    const ids = body?.customerGroupIds
    if (
      !Array.isArray(ids) ||
      !ids.every((id) => typeof id === 'string' && id !== '')
    ) {
      throw new BadRequestException(
        'customerGroupIds must be a list of group ids'
      )
    }
    saveCustomer({
      ...customer,
      customerGroupIds: ids,
      version: customer.version + 1,
    })
  }
}
