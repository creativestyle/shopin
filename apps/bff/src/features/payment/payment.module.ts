import { Module } from '@nestjs/common'
import { PaymentService } from './payment.service'
import {
  PaymentController,
  PaymentNotifyController,
} from './payment.controller'
import { PaymentNotifier } from './payment-notifier'
import { DataSourceModule } from '../../data-source/data-source.module'
import { OrderModule } from '../order/order.module'

@Module({
  imports: [DataSourceModule, OrderModule],
  providers: [PaymentService, PaymentNotifier],
  controllers: [PaymentController, PaymentNotifyController],
  exports: [PaymentService],
})
export class PaymentModule {}
