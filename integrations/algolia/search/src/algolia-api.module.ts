import { Module, Global } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { AlgoliaClientModule } from './client/algolia-client.module'
import {
  AlgoliaCredentialsCheck,
  AlgoliaServiceProviderImpl,
} from './algolia-service-provider'

@Global()
@Module({
  imports: [ConfigModule, AlgoliaClientModule],
  providers: [
    {
      provide: 'ALGOLIA_SERVICE_PROVIDER',
      useClass: AlgoliaServiceProviderImpl,
    },
    AlgoliaCredentialsCheck,
  ],
  exports: [
    AlgoliaClientModule,
    'ALGOLIA_SERVICE_PROVIDER',
    AlgoliaCredentialsCheck,
  ],
})
export class AlgoliaApiModule {}
