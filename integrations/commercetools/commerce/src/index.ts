import type { IntegrationPackage } from '@core/integration-kit'
import { descriptor } from './descriptor'
import { CommercetoolsApiModule } from './commercetools-api.module'
import { classifyCommercetoolsError } from '@integrations/commercetools-core'
import { CommercetoolsCredentialsCheck } from './scope-check'

export * from './commercetools-api.module'
export * from './client/client.module'
export * from './client/user-client.service'
export * from './services'
export * from './interfaces'
export * from './exceptions/invalid-current-password.exception'
export * from './exceptions/email-in-use.exception'
export * from './exceptions/email-unchanged.exception'
export * from './schemas/customer'
export * from './mappers/order'
export * from './schemas/cart'
export { cartFields } from './cart-fields'
export * from './schemas/order'
export * from './helpers/discount-code'
export { mapCartToResponse, mapDiscountCodes } from './mappers/cart'

export { descriptor }

export const integration: IntegrationPackage<'commerce'> = {
  descriptor,
  module: CommercetoolsApiModule,
  port: 'COMMERCETOOLS_SERVICE_PROVIDER',
  classifyError: classifyCommercetoolsError,
  credentialsCheck: CommercetoolsCredentialsCheck,
}
