import type { IntegrationPackage } from '@core/integration-kit'
import { descriptor } from './descriptor'
import { MOCK_SERVICE_PROVIDER, MockApiModule } from './mock-api.module'

export * from './mock-api.module'
export { ProductService } from './services/product.service'
export { ProductCollectionService } from './services/product-collection.service'
export { NavigationService } from './services/navigation.service'
export { CartService } from './services/cart.service'
export { OrderService } from './services/order.service'
export { PaidOrderService } from './services/paid-order.service'
export { CustomerService } from './services/customer.service'
export { CustomerAddressService } from './services/customer-address.service'
export { CustomerLinkService } from './services/customer-link.service'
export * from './generators'
export * from './test-hooks'
export { descriptor }

export const integration: IntegrationPackage<'commerce'> = {
  descriptor,
  module: MockApiModule,
  port: MOCK_SERVICE_PROVIDER,
}
