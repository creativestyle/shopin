import type { Port } from '@core/integration-kit'
import { Injectable } from '@nestjs/common'
import { CommercetoolsServiceProvider } from './interfaces'
import {
  ProductService,
  ProductCollectionService,
  ProductSearchService,
  NavigationService,
  CommercetoolsCustomerService,
  CommercetoolsCustomerAddressService,
  CommercetoolsCustomerLinkService,
  CartService,
  CartPaymentService,
  StoreConfigService,
  OrderService,
  PaidOrderService,
  WishlistService,
} from './services'

@Injectable()
export class CommercetoolsServiceProviderImpl
  implements CommercetoolsServiceProvider, Port<'commerce'>
{
  constructor(
    private readonly productService: ProductService,
    private readonly productCollectionService: ProductCollectionService,
    private readonly productSearchService: ProductSearchService,
    private readonly navigationService: NavigationService,
    private readonly customerService: CommercetoolsCustomerService,
    private readonly customerAddressService: CommercetoolsCustomerAddressService,
    private readonly customerLinkService: CommercetoolsCustomerLinkService,
    private readonly cartService: CartService,
    private readonly cartPaymentService: CartPaymentService,
    private readonly storeConfigService: StoreConfigService,
    private readonly orderService: OrderService,
    private readonly paidOrderService: PaidOrderService,
    private readonly wishlistService: WishlistService
  ) {}

  getServices() {
    return {
      productService: this.productService,
      productCollectionService: this.productCollectionService,
      productSearchService: this.productSearchService,
      navigationService: this.navigationService,
      customerService: this.customerService,
      customerAddressService: this.customerAddressService,
      customerLinkService: this.customerLinkService,
      cartService: this.cartService,
      cartPaymentService: this.cartPaymentService,
      storeConfigService: this.storeConfigService,
      orderService: this.orderService,
      paidOrderService: this.paidOrderService,
      wishlistService: this.wishlistService,
    }
  }
}
