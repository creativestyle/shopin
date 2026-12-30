import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { MockCoreModule } from '@integrations/mock-core'
import { MockClientModule } from './client/client.module'
import * as services from './services'
import { MockServiceProviderImpl } from './mock-service-provider'
import { MockCustomerHooksController } from './test-hooks/mock-customer-hooks.controller'
import { MockOrderHooksController } from './test-hooks/mock-order-hooks.controller'
import { MockStockHooksController } from './test-hooks/mock-stock-hooks.controller'
import { MockCustomerRemovalHooksController } from './test-hooks/mock-customer-removal-hooks.controller'

export const MOCK_SERVICE_PROVIDER = 'MOCK_SERVICE_PROVIDER'

@Module({
  imports: [ConfigModule, MockClientModule, MockCoreModule],
  controllers: [
    MockCustomerHooksController,
    MockOrderHooksController,
    MockStockHooksController,
    MockCustomerRemovalHooksController,
  ],
  providers: [
    ...Object.values(services),
    {
      provide: MOCK_SERVICE_PROVIDER,
      useClass: MockServiceProviderImpl,
    },
  ],
  exports: [
    MockClientModule,
    ...Object.values(services),
    MOCK_SERVICE_PROVIDER,
  ],
})
export class MockApiModule {}
