import { Module, Global } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { CommercetoolsClientModule } from './client/client.module'
import * as services from './services'
import { CommercetoolsServiceProviderImpl } from './commercetools-service-provider'
import { CommercetoolsCredentialsCheck } from './scope-check'
import { CommercetoolsStores } from './config/stores'
import { TailoredSlugs } from './config/tailored-slugs'
import { CartShippingMode } from './config/shipping-mode'
import { CartInventoryMode } from './config/inventory-mode'
import { BestSelling } from './config/best-selling'
import { OrderMessagesController } from './sales/order-messages.controller'
import { PORT } from './descriptor'

@Global()
@Module({
  imports: [ConfigModule, CommercetoolsClientModule],
  controllers: [OrderMessagesController],
  providers: [
    ...Object.values(services),
    CommercetoolsCredentialsCheck,
    CommercetoolsStores,
    TailoredSlugs,
    CartShippingMode,
    CartInventoryMode,
    BestSelling,
    {
      provide: PORT,
      useClass: CommercetoolsServiceProviderImpl,
    },
  ],
  exports: [
    CommercetoolsClientModule,
    ...Object.values(services),
    PORT,
    CommercetoolsCredentialsCheck,
  ],
})
export class CommercetoolsApiModule {}
