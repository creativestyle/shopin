import { Module } from '@nestjs/common'
import { MockCoreModule } from '@integrations/mock-core'
import * as services from './services/auth'
import { MockAuthServiceProviderImpl } from './mock-auth-service-provider'

export const MOCK_AUTH_SERVICE_PROVIDER = 'MOCK_AUTH_SERVICE_PROVIDER'

@Module({
  imports: [MockCoreModule],
  providers: [
    ...Object.values(services),
    {
      provide: MOCK_AUTH_SERVICE_PROVIDER,
      useClass: MockAuthServiceProviderImpl,
    },
  ],
  exports: [MOCK_AUTH_SERVICE_PROVIDER],
})
export class MockAuthModule {}
