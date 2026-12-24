import type { IntegrationPackage } from '@core/integration-kit'
import { descriptor } from './descriptor'
import { MOCK_CMS_SERVICE_PROVIDER, MockCmsModule } from './mock-cms.module'

export * from './mock-cms.module'
export { PageService } from './services/page.service'
export { LayoutService } from './services/layout.service'
export { ProductMediaService } from './services/product-media.service'
export { descriptor }

export const integration: IntegrationPackage<'cms'> = {
  descriptor,
  module: MockCmsModule,
  port: MOCK_CMS_SERVICE_PROVIDER,
}
