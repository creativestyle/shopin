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
import {
  SHIP_DELIVERY_COUNTS,
  type ShipDeliveryCount,
  shipOrder,
} from './ship-order'

/** Set to `true` to serve the mock's back-office hooks: for test stacks only, never a public demo. */
export const MOCK_COMMERCE_TEST_HOOKS = 'MOCK_COMMERCE_TEST_HOOKS'

/** Back-office steps for tests; served only with mock commerce and MOCK_COMMERCE_TEST_HOOKS=true. */
@Controller('mock-commerce/orders')
export class MockOrderHooksController {
  constructor(private readonly config: ConfigService) {}

  @Post(':orderId/ship')
  @HttpCode(204)
  ship(
    @Param('orderId') orderId: string,
    @Body() body?: { deliveries?: unknown }
  ): void {
    // Anyone could ship any order here, so only the exact value true serves it
    if (this.config.get<string>(MOCK_COMMERCE_TEST_HOOKS) !== 'true') {
      throw new NotFoundException()
    }
    const count = body?.deliveries ?? 1
    if (!SHIP_DELIVERY_COUNTS.includes(count as ShipDeliveryCount)) {
      throw new BadRequestException('deliveries must be 1 or 2')
    }
    shipOrder(orderId, count as ShipDeliveryCount)
  }
}
