import type { IntegrationPackage } from '@core/integration-kit'
import { descriptor } from './descriptor'
import { MOCK_AUTH_SERVICE_PROVIDER, MockAuthModule } from './mock-auth.module'

export * from './mock-auth.module'
export * from './services/auth'
export * from './inbox'
export * from './social'
export { descriptor }

export const integration: IntegrationPackage<'auth'> = {
  descriptor,
  module: MockAuthModule,
  port: MOCK_AUTH_SERVICE_PROVIDER,
}
