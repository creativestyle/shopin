import { Module } from '@nestjs/common'
import { PaymentService } from './payment.service'
import {
  PaymentController,
  PaymentNotifyController,
} from './payment.controller'
import { PaymentNotifier } from './payment-notifier'
import { StorefrontRevalidator } from './storefront-revalidator'
import { DataSourceModule } from '../../data-source/data-source.module'
import { OrderModule } from '../order/order.module'
import { MaintenanceGuard } from '../../common/maintenance/maintenance.guard'

@Module({
  imports: [DataSourceModule, OrderModule],
  providers: [
    PaymentService,
    PaymentNotifier,
    StorefrontRevalidator,
    MaintenanceGuard,
  ],
  controllers: [PaymentController, PaymentNotifyController],
  exports: [PaymentService],
})
export class PaymentModule {}
