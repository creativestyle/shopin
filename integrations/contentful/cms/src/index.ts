import type { IntegrationPackage } from '@core/integration-kit'
import { descriptor } from './descriptor'
import { ContentfulApiModule } from './contentful-api.module'
import { classifyContentfulError } from './errors'
import { ContentfulCredentialsCheck } from './contentful-service-provider'

export * from './contentful-api.module'
export * from './constants/query-limits'
export * from './image-loader'
export * from './services'
export * from './interfaces'
export * from './schemas'
export * from './mappers'
export * from './graphql'

export { descriptor }

export const integration: IntegrationPackage<'cms'> = {
  descriptor,
  module: ContentfulApiModule,
  port: 'CONTENTFUL_SERVICE_PROVIDER',
  classifyError: classifyContentfulError,
  credentialsCheck: ContentfulCredentialsCheck,
}
