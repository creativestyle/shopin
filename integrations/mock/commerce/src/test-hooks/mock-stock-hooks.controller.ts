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
  isStockProductSlug,
  setSlugStock,
} from '../generators/shopin-sale-status'
import { assertTestHooksServed } from './mock-order-hooks.controller'

/** Stock changes for tests, e.g. a line that becomes short after it was added; same gating as the order hooks. */
@Controller('mock-commerce/stock')
export class MockStockHooksController {
  constructor(private readonly config: ConfigService) {}

  /** Sets a stock fixture variant's stock; `availableQuantity: null` restores the fixture's. */
  @Post(':slug')
  @HttpCode(204)
  setStock(
    @Param('slug') slug: string,
    @Body() body?: { variantId?: unknown; availableQuantity?: unknown }
  ): void {
    assertTestHooksServed(this.config)
    if (!isStockProductSlug(slug)) {
      throw new NotFoundException(`No stock fixture: ${slug}`)
    }
    const variantId = body?.variantId
    const quantity = body?.availableQuantity
    if (typeof variantId !== 'string' || variantId === '') {
      throw new BadRequestException('variantId must be a variant id')
    }
    if (
      quantity !== null &&
      (!Number.isInteger(quantity) || (quantity as number) < 0)
    ) {
      throw new BadRequestException(
        'availableQuantity must be a whole number, 0 or more, or null'
      )
    }
    setSlugStock(
      slug,
      variantId,
      quantity === null ? undefined : (quantity as number)
    )
  }
}
