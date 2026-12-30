import { Injectable, Module } from '@nestjs/common'
import type { Port } from '@core/integration-kit'
import { PageService } from './services/page.service'
import { LayoutService } from './services/layout.service'
import { ProductMediaService } from './services/product-media.service'

export const MOCK_CMS_SERVICE_PROVIDER = 'MOCK_CMS_SERVICE_PROVIDER'

@Injectable()
export class MockCmsServiceProvider implements Port<'cms'> {
  constructor(
    private readonly pageService: PageService,
    private readonly layoutService: LayoutService,
    private readonly productMediaService: ProductMediaService
  ) {}

  getServices() {
    return {
      pageService: this.pageService,
      layoutService: this.layoutService,
      productMediaService: this.productMediaService,
    }
  }
}

@Module({
  providers: [
    PageService,
    LayoutService,
    ProductMediaService,
    { provide: MOCK_CMS_SERVICE_PROVIDER, useClass: MockCmsServiceProvider },
  ],
  exports: [MOCK_CMS_SERVICE_PROVIDER],
})
export class MockCmsModule {}
