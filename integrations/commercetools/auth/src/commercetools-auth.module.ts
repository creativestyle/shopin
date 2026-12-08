import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { CommercetoolsAuthClientModule } from './client/client.module'
import * as services from './services'
import { CommercetoolsErrorMatcher } from './utils/commercetools-error-matcher'
import { CommercetoolsAuthServiceProviderImpl } from './commercetools-auth-service-provider'

@Module({
  imports: [ConfigModule, CommercetoolsAuthClientModule],
  providers: [
    CommercetoolsErrorMatcher,
    ...Object.values(services),
    {
      provide: 'COMMERCETOOLS_AUTH_SERVICE_PROVIDER',
      useClass: CommercetoolsAuthServiceProviderImpl,
    },
  ],
  exports: [
    ...Object.values(services),
    'COMMERCETOOLS_AUTH_SERVICE_PROVIDER',
    // with the core module: its CommercetoolsClientToken is sign-in's check
    CommercetoolsAuthClientModule,
  ],
})
export class CommercetoolsAuthModule {}
