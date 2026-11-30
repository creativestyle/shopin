import { type Provider } from '@nestjs/common'
import { port } from '@core/integration-kit'
import { clientProviders } from '@integrations/commercetools-core'
import { commercetoolsErrorMeaning } from '@integrations/commercetools-core'
import * as services from './services'
import { CommercetoolsErrorMatcher } from './utils/commercetools-error-matcher'
import { CommercetoolsAuthServiceProviderImpl } from './commercetools-auth-service-provider'
import { CommercetoolsIdentityProvider } from './identity'

const SERVICES = Object.values(services).filter(
  (v) => typeof v === 'function'
) as Provider[]

/** commercetools sign-in (identity, plus the account flows commercetools runs itself). Shares only the package-internal client. */
export default port('auth', {
  providers: [
    ...clientProviders,
    CommercetoolsErrorMatcher,
    ...SERVICES,
    CommercetoolsIdentityProvider,
    CommercetoolsAuthServiceProviderImpl,
  ],
  inject: [CommercetoolsIdentityProvider, CommercetoolsAuthServiceProviderImpl],
  useFactory: (
    identity: CommercetoolsIdentityProvider,
    flows: CommercetoolsAuthServiceProviderImpl
  ) => ({
    signIn: identity.signIn.bind(identity),
    signUp: identity.signUp.bind(identity),
    signOut: identity.signOut.bind(identity),
    refresh: identity.refresh.bind(identity),
    accountFlows: flows.getAuthServices(),
  }),
  // the BFF takes only platform failures (502–504) from it for sign-in: the session check reads the 4xx itself
  errors: commercetoolsErrorMeaning,
})
