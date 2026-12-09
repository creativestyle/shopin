import { Module, Global } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { CommercetoolsClientModule } from './client/client.module'
import * as services from './services'
import { CommercetoolsServiceProviderImpl } from './commercetools-service-provider'
import { CommercetoolsCredentialsCheck } from './scope-check'
import { CommercetoolsStores } from './config/stores'
import { TailoredSlugs } from './config/tailored-slugs'
import { PORT } from './descriptor'

@Global()
@Module({
  imports: [ConfigModule, CommercetoolsClientModule],
  providers: [
    ...Object.values(services),
    CommercetoolsCredentialsCheck,
    CommercetoolsStores,
    TailoredSlugs,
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
