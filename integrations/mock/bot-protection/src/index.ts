import { Injectable, Module } from '@nestjs/common'
import type { IntegrationPackage, Port } from '@core/integration-kit'
import { MockBotProtectionService } from './bot-protection.service'
import { descriptor } from './descriptor'

export * from './bot-protection.service'
export { descriptor }

export const MOCK_BOT_PROTECTION_SERVICE_PROVIDER =
  'MOCK_BOT_PROTECTION_SERVICE_PROVIDER'

@Injectable()
export class MockBotProtectionServiceProvider implements Port<'bot-protection'> {
  constructor(
    private readonly botProtectionService: MockBotProtectionService
  ) {}

  getServices() {
    return { botProtectionService: this.botProtectionService }
  }
}

@Module({
  providers: [
    MockBotProtectionService,
    {
      provide: MOCK_BOT_PROTECTION_SERVICE_PROVIDER,
      useClass: MockBotProtectionServiceProvider,
    },
  ],
  exports: [MOCK_BOT_PROTECTION_SERVICE_PROVIDER],
})
export class MockBotProtectionModule {}

export const integration: IntegrationPackage<'bot-protection'> = {
  descriptor,
  module: MockBotProtectionModule,
  port: MOCK_BOT_PROTECTION_SERVICE_PROVIDER,
}
