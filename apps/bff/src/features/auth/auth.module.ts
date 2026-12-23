import { Module, Global } from '@nestjs/common'
import { AuthService } from './auth.service'
import { CustomerLinkService } from './customer-link.service'
import { SocialSignInCookie } from './social-sign-in-cookie'
import { AuthController } from './auth.controller'
import { DataSourceModule } from '../../data-source/data-source.module'
import { TokenManagementModule } from '../../common/token-management/token-management.module'
import { CartIdModule } from '../cart-id/cart-id.module'
import { CustomerModule } from '../customer/customer.module'
import { WishlistModule } from '../wishlist/wishlist.module'
import { WishlistIdModule } from '../wishlist-id/wishlist-id.module'

@Global()
@Module({
  imports: [
    DataSourceModule,
    TokenManagementModule,
    CartIdModule,
    CustomerModule,
    WishlistModule,
    WishlistIdModule,
  ],
  providers: [AuthService, CustomerLinkService, SocialSignInCookie],
  controllers: [AuthController],
  exports: [AuthService],
})
export class AuthModule {}
