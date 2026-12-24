import { Injectable, Module } from '@nestjs/common'
import type { IntegrationPackage, Port } from '@core/integration-kit'
import { descriptor } from './descriptor'
import { MockEmailService } from './email.service'

export * from './email.service'
export { descriptor }

export const MOCK_EMAIL_SERVICE_PROVIDER = 'MOCK_EMAIL_SERVICE_PROVIDER'

@Injectable()
export class MockEmailServiceProvider implements Port<'email'> {
  constructor(private readonly emailService: MockEmailService) {}

  getServices() {
    return { emailService: this.emailService }
  }
}

@Module({
  providers: [
    MockEmailService,
    {
      provide: MOCK_EMAIL_SERVICE_PROVIDER,
      useClass: MockEmailServiceProvider,
    },
  ],
  exports: [MOCK_EMAIL_SERVICE_PROVIDER],
})
export class MockEmailModule {}

export const integration: IntegrationPackage<'email'> = {
  descriptor,
  module: MockEmailModule,
  port: MOCK_EMAIL_SERVICE_PROVIDER,
}
