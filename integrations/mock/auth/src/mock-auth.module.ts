import { Module } from '@nestjs/common'
import { ConditionalModule } from '@nestjs/config'
import { MockCoreModule } from '@integrations/mock-core'
import * as services from './services/auth'
import {
  MOCK_AUTH_TEST_INBOX,
  MockInboxModule,
} from './inbox/mock-inbox.module'
import { MockAuthServiceProviderImpl } from './mock-auth-service-provider'

export const MOCK_AUTH_SERVICE_PROVIDER = 'MOCK_AUTH_SERVICE_PROVIDER'

@Module({
  imports: [
    MockCoreModule,
    // Waits for .env: anyone could read a reset token here, so only test stacks turn it on
    ConditionalModule.registerWhen(
      MockInboxModule,
      (env) => env[MOCK_AUTH_TEST_INBOX] === 'true'
    ),
  ],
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
