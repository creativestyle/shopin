import { port } from '@core/integration-kit'
import {
  clientProviders,
  sharedClientProviders,
  commercetoolsErrorMeaning,
  OAuthTokenService,
} from '@integrations/commercetools-core'
import {
  CommercetoolsConfirmEmailService,
  CommercetoolsGenerateEmailTokenService,
  CommercetoolsGeneratePasswordTokenService,
  CommercetoolsLoginService,
  CommercetoolsLogoutService,
  CommercetoolsRegisterService,
  CommercetoolsResetPasswordService,
} from './services'
import { CommercetoolsErrorMatcher } from './utils/commercetools-error-matcher'
import { CommercetoolsIdentityProvider } from './identity'

/** commercetools sign-in (identity, plus the account flows commercetools runs itself). Shares only the package-internal client. */
export default port('auth', {
  shared: sharedClientProviders,
  providers: [
    ...clientProviders,
    OAuthTokenService,
    CommercetoolsErrorMatcher,
    CommercetoolsLoginService,
    CommercetoolsLogoutService,
    CommercetoolsRegisterService,
    CommercetoolsConfirmEmailService,
    CommercetoolsGenerateEmailTokenService,
    CommercetoolsGeneratePasswordTokenService,
    CommercetoolsResetPasswordService,
    CommercetoolsIdentityProvider,
  ],
  inject: [
    CommercetoolsIdentityProvider,
    CommercetoolsRegisterService,
    CommercetoolsConfirmEmailService,
    CommercetoolsGenerateEmailTokenService,
    CommercetoolsGeneratePasswordTokenService,
    CommercetoolsResetPasswordService,
  ],
  useFactory: (
    identity: CommercetoolsIdentityProvider,
    registerService: CommercetoolsRegisterService,
    confirmEmailService: CommercetoolsConfirmEmailService,
    generateEmailTokenService: CommercetoolsGenerateEmailTokenService,
    forgotPasswordService: CommercetoolsGeneratePasswordTokenService,
    resetPasswordService: CommercetoolsResetPasswordService
  ) => ({
    signIn: identity.signIn.bind(identity),
    signUp: identity.signUp.bind(identity),
    signOut: identity.signOut.bind(identity),
    refresh: identity.refresh.bind(identity),
    // the flows the BFF runs through the port
    accountFlows: {
      registerService,
      confirmEmailService,
      generateEmailTokenService,
      forgotPasswordService,
      resetPasswordService,
    },
  }),
  // the BFF takes only platform failures (502–504) from it for sign-in: the session check reads the 4xx itself
  errors: commercetoolsErrorMeaning,
})
