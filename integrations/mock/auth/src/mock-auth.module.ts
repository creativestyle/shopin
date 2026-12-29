import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { MockCoreModule } from '@integrations/mock-core'
import * as services from './services/auth'
import { MockInboxController } from './inbox/mock-inbox.controller'
import { MockSocialConsentController } from './social/consent.controller'
import { MockSocialSignInService } from './social/social-sign-in.service'
import { MockAuthServiceProviderImpl } from './mock-auth-service-provider'

export const MOCK_AUTH_SERVICE_PROVIDER = 'MOCK_AUTH_SERVICE_PROVIDER'

@Module({
  imports: [ConfigModule, MockCoreModule],
  controllers: [MockInboxController, MockSocialConsentController],
  providers: [
    ...Object.values(services),
    MockSocialSignInService,
    {
      provide: MOCK_AUTH_SERVICE_PROVIDER,
      useClass: MockAuthServiceProviderImpl,
    },
  ],
  exports: [MOCK_AUTH_SERVICE_PROVIDER],
})
export class MockAuthModule {}
