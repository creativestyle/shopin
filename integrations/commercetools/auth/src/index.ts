import type { IntegrationPackage } from '@core/integration-kit'
import { descriptor } from './descriptor'
import { CommercetoolsAuthModule } from './commercetools-auth.module'
import {
  classifyCommercetoolsError,
  CommercetoolsClientToken,
} from '@integrations/commercetools-core'

export * from './commercetools-auth.module'
export * from './services'
export * from './interfaces'
export * from './utils/commercetools-error-matcher'

export { descriptor }

export const integration: IntegrationPackage<'auth'> = {
  descriptor,
  module: CommercetoolsAuthModule,
  port: 'COMMERCETOOLS_AUTH_SERVICE_PROVIDER',
  classifyError: classifyCommercetoolsError,
  // Sign-in uses commerce's API client: the same answer, from the one request shared through the core module
  credentialsCheck: CommercetoolsClientToken,
}
