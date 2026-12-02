import { Module } from '@nestjs/common'
import { PaymentService } from './payment.service'
import { PaymentController } from './payment.controller'
import { DataSourceModule } from '../../data-source/data-source.module'
import { TokenManagementModule } from '../../common/token-management/token-management.module'
import { CartIdModule } from '../cart-id/cart-id.module'

@Module({
  imports: [DataSourceModule, TokenManagementModule, CartIdModule],
  providers: [PaymentService],
  controllers: [PaymentController],
  exports: [PaymentService],
})
export class PaymentModule {}
