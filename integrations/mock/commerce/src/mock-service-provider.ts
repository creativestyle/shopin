import { Injectable } from '@nestjs/common'
import type { Port } from '@core/integration-kit'
import {
  ProductService,
  ProductCollectionService,
  ProductSearchService,
  NavigationService,
  CartService,
  CartPaymentService,
  OrderService,
  PaidOrderService,
  StoreConfigService,
  WishlistService,
  CustomerService,
  CustomerAddressService,
  CustomerLinkService,
} from './services'

@Injectable()
export class MockServiceProviderImpl implements Port<'commerce'> {
  constructor(
    private readonly productService: ProductService,
    private readonly productCollectionService: ProductCollectionService,
    private readonly productSearchService: ProductSearchService,
    private readonly navigationService: NavigationService,
    private readonly cartService: CartService,
    private readonly cartPaymentService: CartPaymentService,
    private readonly orderService: OrderService,
    private readonly paidOrderService: PaidOrderService,
    private readonly storeConfigService: StoreConfigService,
    private readonly wishlistService: WishlistService,
    private readonly customerService: CustomerService,
    private readonly customerAddressService: CustomerAddressService,
    private readonly customerLinkService: CustomerLinkService
  ) {}

  getServices() {
    return {
      productService: this.productService,
      productCollectionService: this.productCollectionService,
      productSearchService: this.productSearchService,
      navigationService: this.navigationService,
      cartService: this.cartService,
      cartPaymentService: this.cartPaymentService,
      orderService: this.orderService,
      paidOrderService: this.paidOrderService,
      storeConfigService: this.storeConfigService,
      wishlistService: this.wishlistService,
      customerService: this.customerService,
      customerAddressService: this.customerAddressService,
      customerLinkService: this.customerLinkService,
    }
  }
}
