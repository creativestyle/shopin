import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Post,
  Put,
  Delete,
  HttpCode,
  HttpStatus,
  UseInterceptors,
} from '@nestjs/common'
import {
  ApiTags,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger'
import { CartService } from './cart.service'
import { FrontendSafeException } from '../../common/errors/frontend-safe.exception'
import {
  AddToCartRequestSchema,
  UpdateCartItemRequestSchema,
  RemoveCartItemRequestSchema,
  SetBillingAddressRequestSchema,
  SetShippingAddressRequestSchema,
  CartResponseSchema,
  ApplyDiscountCodeRequestSchema,
  RemoveDiscountCodeRequestSchema,
  SetCartFieldsRequestSchema,
  InsufficientStockError,
  LineItemNotSoldError,
  SetShippingSplitRequestSchema,
  SetSplitShippingMethodRequestSchema,
  SplitShippingKeySchema,
} from '@core/contracts/cart/cart'
import {
  ShippingMethodsResponseSchema,
  SetShippingMethodRequestSchema,
} from '@core/contracts/cart/shipping-method'
import type {
  CartResponse,
  AddToCartRequest,
  UpdateCartItemRequest,
  RemoveCartItemRequest,
  SetBillingAddressRequest,
  SetShippingAddressRequest,
  ApplyDiscountCodeRequest,
  RemoveDiscountCodeRequest,
  SetCartFieldsRequest,
  SetShippingSplitRequest,
  SetSplitShippingMethodRequest,
} from '@core/contracts/cart/cart'
import type {
  ShippingMethodsResponse,
  SetShippingMethodRequest,
} from '@core/contracts/cart/shipping-method'
import { ZodBody, ZodQuery } from '../../common/validation'
import { CartTokenRefreshInterceptor } from './cart-token-refresh.interceptor'
import { UseCsrfGuard } from '../csrf/csrf.decorator'
import { SecureRateLimit } from '../../common/throttler/secure-rate-limit.decorator'

@Controller('cart')
@ApiTags('cart')
@UseInterceptors(CartTokenRefreshInterceptor)
export class CartController {
  constructor(private readonly cartService: CartService) {}

  // It sets a cookie: a shared cache would hand one shopper's cart and cookie to another
  @Get()
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Cart retrieved successfully or null if no cart exists',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async getCart(): Promise<CartResponse | null> {
    const cart = await this.cartService.getCart()
    if (!cart) {
      return null
    }
    return CartResponseSchema.strip().parse(cart)
  }

  @Post('items')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({
    description: 'Item added to cart successfully',
  })
  @ApiBadRequestResponse({
    description:
      'Invalid request data, a product or variant the shop no longer sells (e.g. outside the store assortment), or more than its stock (reason insufficientStock, with details.availableQuantity)',
  })
  @ApiConflictResponse({
    description: 'The cart changed since the version sent in the body',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async addToCart(
    @ZodBody(AddToCartRequestSchema) request: AddToCartRequest
  ): Promise<CartResponse> {
    const cart = await this.cartService
      .addToCart(request)
      .catch((error: unknown) => {
        if (error instanceof InsufficientStockError) {
          // The body InsufficientStockResponseSchema reads
          throw new FrontendSafeException('insufficientStock', {
            availableQuantity: error.availableQuantity,
          })
        }
        throw error instanceof LineItemNotSoldError
          ? new BadRequestException(error.message, { cause: error })
          : error
      })
    return CartResponseSchema.strip().parse(cart)
  }

  @Put('items')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Cart item updated successfully; quantity 0 removes the line',
  })
  @ApiBadRequestResponse({
    description: 'Invalid request data',
  })
  @ApiConflictResponse({
    description: 'The cart changed since the version sent in the body',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async updateCartItem(
    @ZodBody(UpdateCartItemRequestSchema) request: UpdateCartItemRequest
  ): Promise<CartResponse> {
    return CartResponseSchema.strip().parse(
      await this.cartService.updateCartItem(request)
    )
  }

  @Delete('items')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Cart item removed successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid request data',
  })
  @ApiConflictResponse({
    description: 'The cart changed since the version sent in the body',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async removeCartItem(
    @ZodBody(RemoveCartItemRequestSchema) request: RemoveCartItemRequest
  ): Promise<CartResponse> {
    return CartResponseSchema.strip().parse(
      await this.cartService.removeCartItem(request)
    )
  }

  @Post('discount-code')
  @SecureRateLimit()
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Discount code applied successfully',
  })
  @ApiBadRequestResponse({
    description:
      'Code rejected; body carries a reason of invalid, inactive, outOfPeriod, notApplicable, usedUp, notCombinable or alreadyApplied',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async applyDiscountCode(
    @ZodBody(ApplyDiscountCodeRequestSchema) request: ApplyDiscountCodeRequest
  ): Promise<CartResponse> {
    return CartResponseSchema.strip().parse(
      await this.cartService.applyDiscountCode(request)
    )
  }

  @Delete('discount-code')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Discount code removed successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid request data',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async removeDiscountCode(
    @ZodBody(RemoveDiscountCodeRequestSchema) request: RemoveDiscountCodeRequest
  ): Promise<CartResponse> {
    return CartResponseSchema.strip().parse(
      await this.cartService.removeDiscountCode(request)
    )
  }

  @Put('fields')
  @SecureRateLimit()
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'Cart fields set; a null value removes one' })
  @ApiBadRequestResponse({
    description:
      'Invalid request data; a field the commerce integration does not declare writable (reason notWritable); a cart carrying another platform Type (reason otherType); or a value of another type than the field takes (reason invalidValue)',
  })
  async setCartFields(
    @ZodBody(SetCartFieldsRequestSchema) request: SetCartFieldsRequest
  ): Promise<CartResponse> {
    return CartResponseSchema.strip().parse(
      await this.cartService.setCartFields(request)
    )
  }

  @Put('billing-address')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Billing address set successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid request data',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async setBillingAddress(
    @ZodBody(SetBillingAddressRequestSchema) request: SetBillingAddressRequest
  ): Promise<CartResponse> {
    return CartResponseSchema.strip().parse(
      await this.cartService.setBillingAddress(request)
    )
  }

  @Put('shipping-address')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Shipping address set successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid request data',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async setShippingAddress(
    @ZodBody(SetShippingAddressRequestSchema) request: SetShippingAddressRequest
  ): Promise<CartResponse> {
    return CartResponseSchema.strip().parse(
      await this.cartService.setShippingAddress(request)
    )
  }

  @Get('shipping-methods')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description:
      'Shipping methods retrieved successfully; with splitKey, those of that address of a split cart',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async getShippingMethods(
    @ZodQuery(SplitShippingKeySchema.optional(), 'splitKey') splitKey?: string
  ): Promise<ShippingMethodsResponse> {
    return ShippingMethodsResponseSchema.parse(
      await this.cartService.getShippingMethods(splitKey)
    )
  }

  @Put('shipping-method')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Shipping method set successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid request data',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async setShippingMethod(
    @ZodBody(SetShippingMethodRequestSchema) request: SetShippingMethodRequest
  ): Promise<CartResponse> {
    const cart = await this.cartService.setShippingMethod(request)
    return CartResponseSchema.strip().parse(cart)
  }

  @Put('shipping-split')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description:
      'The cart ships to these addresses, each line quantity as given; earlier delivery methods of a split are dropped',
  })
  @ApiBadRequestResponse({
    description:
      'Invalid request data; reason overAssigned for more of a line than the cart holds, or notSplittable for a cart that cannot ship to several addresses',
  })
  async setShippingSplit(
    @ZodBody(SetShippingSplitRequestSchema) request: SetShippingSplitRequest
  ): Promise<CartResponse> {
    return CartResponseSchema.strip().parse(
      await this.cartService.setShippingSplit(request)
    )
  }

  @Put('shipping-split/method')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'Delivery method set for that address' })
  @ApiBadRequestResponse({
    description: 'Invalid request data; reason notSplittable',
  })
  @ApiNotFoundResponse({
    description: 'No such address in the split, or no such method for it',
  })
  async setSplitShippingMethod(
    @ZodBody(SetSplitShippingMethodRequestSchema)
    request: SetSplitShippingMethodRequest
  ): Promise<CartResponse> {
    return CartResponseSchema.strip().parse(
      await this.cartService.setSplitShippingMethod(request)
    )
  }

  @Delete('shipping-split')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'The cart ships to one address again',
  })
  @ApiBadRequestResponse({ description: 'Reason notSplittable' })
  async removeShippingSplit(): Promise<CartResponse> {
    return CartResponseSchema.strip().parse(
      await this.cartService.removeShippingSplit()
    )
  }

  @Delete()
  @UseCsrfGuard()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOkResponse({
    description: 'Cart ID cleared successfully',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async clearCartId(): Promise<void> {
    await this.cartService.clearCartId()
  }
}
