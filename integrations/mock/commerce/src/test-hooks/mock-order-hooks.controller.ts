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
import { ENV_DEFAULTS } from '@config/constants'
import type { ReturnItemStatus } from '@core/contracts/order/return'
import {
  SHIP_DELIVERY_COUNTS,
  type ShipDeliveryCount,
  shipOrder,
} from './ship-order'
import { deliverOrder, progressReturn, RETURN_PROGRESS } from './deliver-order'
import { removeCartPrice } from './refuse-order'

/** Set to `true` to serve the mock's back-office hooks: for test stacks only, never a public demo. */
export const MOCK_COMMERCE_TEST_HOOKS = 'MOCK_COMMERCE_TEST_HOOKS'

/** Anyone could change any order or stock through a hook, so only the exact value true serves them; else 404. */
export function assertTestHooksServed(config: ConfigService): void {
  if (
    (config.get<string>(MOCK_COMMERCE_TEST_HOOKS) ||
      ENV_DEFAULTS.MOCK_COMMERCE_TEST_HOOKS) !== 'true'
  ) {
    throw new NotFoundException()
  }
}

/** Back-office steps for tests; served only with mock commerce and MOCK_COMMERCE_TEST_HOOKS=true. */
@Controller('mock-commerce/orders')
export class MockOrderHooksController {
  constructor(private readonly config: ConfigService) {}

  private assertServed(): void {
    assertTestHooksServed(this.config)
  }

  @Post(':orderId/ship')
  @HttpCode(204)
  ship(
    @Param('orderId') orderId: string,
    @Body() body?: { deliveries?: unknown }
  ): void {
    this.assertServed()
    const count = body?.deliveries ?? 1
    if (!SHIP_DELIVERY_COUNTS.includes(count as ShipDeliveryCount)) {
      throw new BadRequestException('deliveries must be 1 or 2')
    }
    shipOrder(orderId, count as ShipDeliveryCount)
  }

  /** The cart's order is refused for a missing price from now on. */
  @Post('missing-price/:cartId')
  @HttpCode(204)
  missingPrice(@Param('cartId') cartId: string): void {
    this.assertServed()
    removeCartPrice(cartId)
  }

  @Post(':orderId/deliver')
  @HttpCode(204)
  deliver(
    @Param('orderId') orderId: string,
    @Body() body?: { daysAgo?: unknown }
  ): void {
    this.assertServed()
    const daysAgo = body?.daysAgo ?? 0
    if (!Number.isInteger(daysAgo) || (daysAgo as number) < 0) {
      throw new BadRequestException('daysAgo must be a whole number, 0 or more')
    }
    deliverOrder(orderId, daysAgo as number)
  }

  @Post(':orderId/returns/:returnItemId')
  @HttpCode(204)
  progressReturn(
    @Param('orderId') orderId: string,
    @Param('returnItemId') returnItemId: string,
    @Body() body?: { status?: unknown }
  ): void {
    this.assertServed()
    if (!RETURN_PROGRESS.includes(body?.status as ReturnItemStatus)) {
      throw new BadRequestException(
        `status must be one of ${RETURN_PROGRESS.join(', ')}`
      )
    }
    progressReturn(orderId, returnItemId, body?.status as ReturnItemStatus)
  }
}
