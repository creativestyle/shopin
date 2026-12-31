import {
  Controller,
  Get,
  Post,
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
  ApiInternalServerErrorResponse,
} from '@nestjs/swagger'
import { WishlistService } from './wishlist.service'
import {
  AddToWishlistRequestSchema,
  RemoveFromWishlistRequestSchema,
  WishlistLimitSchema,
  WishlistPageSchema,
  WishlistResponseSchema,
} from '@core/contracts/wishlist/wishlist'
import type {
  WishlistResponse,
  AddToWishlistRequest,
  RemoveFromWishlistRequest,
} from '@core/contracts/wishlist/wishlist'
import { ZodBody, ZodQuery } from '../../common/validation'
import { UseCsrfGuard } from '../csrf/csrf.decorator'
import { TokenRefreshInterceptor } from '../../common/token-management/token-refresh.interceptor'

@Controller('wishlist')
@ApiTags('wishlist')
@UseInterceptors(TokenRefreshInterceptor)
export class WishlistController {
  constructor(private readonly wishlistService: WishlistService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description:
      'Wishlist retrieved successfully or null if no wishlist exists',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async getWishlist(
    @ZodQuery(WishlistPageSchema, 'page') page?: number,
    @ZodQuery(WishlistLimitSchema, 'limit') limit?: number
  ): Promise<WishlistResponse | null> {
    const wishlist = await this.wishlistService.getWishlist(page, limit)
    if (!wishlist) {
      return null
    }
    return WishlistResponseSchema.strip().parse(wishlist)
  }

  @Post('items')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({
    description: 'Item added to wishlist successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid request data',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async addToWishlist(
    @ZodBody(AddToWishlistRequestSchema) request: AddToWishlistRequest
  ): Promise<WishlistResponse> {
    return WishlistResponseSchema.strip().parse(
      await this.wishlistService.addToWishlist(request)
    )
  }

  @Delete('items')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Item removed from wishlist successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid request data',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async removeFromWishlist(
    @ZodBody(RemoveFromWishlistRequestSchema) request: RemoveFromWishlistRequest
  ): Promise<WishlistResponse> {
    return WishlistResponseSchema.strip().parse(
      await this.wishlistService.removeFromWishlist(request)
    )
  }
}
