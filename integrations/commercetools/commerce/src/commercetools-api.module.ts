import { Module, Global } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { CommercetoolsClientModule } from './client/client.module'
import * as services from './services'
import { CommercetoolsServiceProviderImpl } from './commercetools-service-provider'
import { CommercetoolsScopeCheck } from './scope-check'
import { CommercetoolsStores } from './config/stores'
import { PORT } from './descriptor'

@Global()
@Module({
  imports: [ConfigModule, CommercetoolsClientModule],
  providers: [
    ...Object.values(services),
    CommercetoolsScopeCheck,
    CommercetoolsStores,
    {
      provide: PORT,
      useClass: CommercetoolsServiceProviderImpl,
    },
  ],
  exports: [CommercetoolsClientModule, ...Object.values(services), PORT],
})
export class CommercetoolsApiModule {}
