import type { ProductResponse } from '@core/contracts/product/product'
import type {
  VariantReference,
  VariantSaleStatus,
} from '@core/contracts/product/variant-sale-status'
import type { ProductCollectionResponse } from '@core/contracts/product-collection/product-collection'
import type { Filters } from '@core/contracts/product-collection/product-collection-page'
import type { MainNavigationResponse } from '@core/contracts/navigation/main-navigation'
import type { LoginRequest } from '@core/contracts/auth/login'
import type { Identity, SignInResult } from '@core/contracts/auth/identity'
import type { SocialProvider } from '@core/contracts/auth/social-sign-in'
import type {
  RegisterRequest,
  RegisterResponse,
} from '@core/contracts/auth/register'
import type { LogoutRequest } from '@core/contracts/auth/logout'
import type {
  RefreshTokenRequest,
  RefreshTokenResponse,
} from '@core/contracts/auth/refresh-token'
import type {
  AnonymousSessionResponse,
  AnonymousSessionTokenFields,
} from '@core/contracts/auth/anonymous-session'
import type {
  ConfirmEmailRequest,
  ConfirmEmailResponse,
} from '@core/contracts/auth/confirm-email'
import type {
  GenerateEmailTokenRequest,
  GenerateEmailTokenResponse,
} from '@core/contracts/auth/generate-email-token'
import type {
  ForgotPasswordRequest,
  ForgotPasswordResponse,
} from '@core/contracts/auth/forgot-password'
import type {
  ResetPasswordRequest,
  ResetPasswordResponse,
} from '@core/contracts/auth/reset-password'
import type {
  ChangeCustomerEmailRequest,
  ChangeCustomerPasswordRequest,
  CustomerResponse,
  UpdateCustomerRequest,
} from '@core/contracts/customer/customer'
import type {
  CartResponse,
  SetCartFieldsRequest,
  SetBillingAddressRequest,
  SetShippingAddressRequest,
  SplitShippingRequest,
} from '@core/contracts/cart/cart'
import type {
  ShippingMethodsResponse,
  SetShippingMethodRequest,
} from '@core/contracts/cart/shipping-method'
import type {
  KeptRefusalReason,
  PaymentMethodsQuery,
  PaymentMethodsResponse,
  PaymentResult,
  SetPaymentMethodRequest,
} from '@core/contracts/cart/payment-method'
import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import {
  AddAddressRequest,
  AddressesResponse,
  AddressResponse,
  UpdateAddressRequest,
} from '@core/contracts/customer/address'
import type { PlatformStoreConfig } from '@core/contracts/store-config/store-config'
import type {
  GetOrdersRequest,
  OrderResponse,
  OrdersResponse,
} from '@core/contracts/order/order'
import type { CreateReturnRequest } from '@core/contracts/order/return'
import type { SortOption } from '@config/constants'
import type {
  WishlistResponse,
  AddToWishlistRequest,
  RemoveFromWishlistRequest,
} from '@core/contracts/wishlist/wishlist'
import type { ContentPageResponse } from '@core/contracts/content/page'
import type {
  HeaderResponse,
  FooterResponse,
} from '@core/contracts/content/layout'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import type { SearchProvider } from '@core/contracts/product-search/search-provider'

// Define service interfaces for type safety
export interface ProductService {
  getProduct(productSlug: string, variantId?: string): Promise<ProductResponse>
  /** Each variant's sale status, in the order given; one the shop no longer has or outside its store's assortment is not sold. */
  getSaleStatus(variants: VariantReference[]): Promise<VariantSaleStatus[]>
}

export interface ProductSearchParams {
  query: string
  faceted?: boolean
  limit?: number
  page?: number
  filters?: Filters
  priceMin?: number
  priceMax?: number
  sort?: SortOption
  saleOnly?: boolean
}

export interface ProductSearchService {
  searchProducts(params: ProductSearchParams): Promise<ProductSearchResponse>
}

/**
 * Service for fetching product collections (categories) with pagination and sorting support.
 * Handles retrieval of products organized by category, including breadcrumb navigation.
 */
export interface ProductCollectionService {
  /**
   * Fetches a paginated product collection by slug.
   * @param productCollectionSlug - The category slug to fetch products for
   * @param page - Page number (1-indexed) for pagination
   * @param limit - Maximum number of products to return per page
   * @param sort - Sort option for ordering results
   * @param filters - Optional filters to apply to the search
   * @param saleOnly - When true, only return discounted products
   * @param priceMin - Minimum price in cents (optional)
   * @param priceMax - Maximum price in cents (optional)
   * @returns Promise resolving to product list, breadcrumb, total count, and facets
   */
  getProductCollection(
    productCollectionSlug: string,
    page: number,
    limit: number,
    sort?: SortOption,
    filters?: Filters,
    saleOnly?: boolean,
    priceMin?: number,
    priceMax?: number
  ): Promise<ProductCollectionResponse>
}

export interface NavigationService {
  getNavigation(): Promise<MainNavigationResponse>
}

export interface GetCartOptions {
  // Adds stock-based maxQuantity to line items; implementations may ignore it
  withInventory?: boolean
  // Brings prices and code states up to date first; a cart write on platforms that keep them from the last update
  recalculate?: boolean
}

/** Every port honours it: a write whose expectedVersion is not the cart's version is refused with CartVersionConflictError (the shared cart port contract checks it). */
export interface CartWriteOptions {
  // Cart version the caller checked; a newer cart rejects with CartVersionConflictError
  expectedVersion?: number
}

export interface AddDiscountCodeOptions extends CartWriteOptions {
  // Removed in the same update, so a stale code cannot reapply alongside the new one
  replaceDiscountCodeIds?: string[]
}

/** A line to add to a cart: the product's master variant when no variant is named. */
export interface CartLineInput {
  productId: string
  variantId?: string
  quantity: number
}

export interface CartService {
  /**
   * A cart is found only in the language that made it: NotFoundException for a cart of another language's store. Also
   * for a cart that already has its order: for the shop it is gone (no second payment).
   */
  getCart(cartId: string, options?: GetCartOptions): Promise<CartResponse>
  createCart(): Promise<CartResponse>
  /**
   * LineItemNotSoldError for a product or variant no longer sold, or one outside the store's assortment;
   * InsufficientStockError when the cart would then hold more of a stock-tracked variant than its stock.
   */
  addToCart(
    cartId: string,
    productId: string,
    variantId?: string,
    quantity?: number,
    options?: CartWriteOptions
  ): Promise<CartResponse>
  /** All lines or none; LineItemNotSoldError for one no longer sold or outside the store's assortment; any other error fails a reorder. */
  addLineItems(
    cartId: string,
    items: CartLineInput[],
    options?: CartWriteOptions
  ): Promise<CartResponse>
  updateCartItem(
    cartId: string,
    lineItemId: string,
    quantity: number,
    options?: CartWriteOptions
  ): Promise<CartResponse>
  removeCartItem(
    cartId: string,
    lineItemId: string,
    options?: CartWriteOptions
  ): Promise<CartResponse>
  setBillingAddress(
    cartId: string,
    address: SetBillingAddressRequest
  ): Promise<CartResponse>
  setShippingAddress(
    cartId: string,
    address: SetShippingAddressRequest
  ): Promise<CartResponse>
  /** With `splitKey`: the methods for that address of a split cart. */
  getShippingMethods(
    cartId: string,
    splitKey?: string
  ): Promise<ShippingMethodsResponse>
  setShippingMethod(
    cartId: string,
    request: SetShippingMethodRequest
  ): Promise<CartResponse>
  /**
   * Shipping to several addresses; an integration without it leaves out all three, and its carts are not `splittable`.
   * The split replaces the previous one, its methods included; the cart's single shipping method is unset. Each new
   * address starts with the integration's default method for it, or none. Setting one shipping address or method
   * afterwards ends the split. A lowered line quantity is taken from the last addresses first; a raised one stays
   * partly unassigned until the next split. ShippingSplitError: `overAssigned` for more of a line than the cart holds,
   * `notSplittable` for a cart that cannot, `noShippingMethod` for an address no method serves.
   */
  setShippingSplit?(
    cartId: string,
    shipping: SplitShippingRequest[]
  ): Promise<CartResponse>
  /** NotFoundException for a key the split does not have, or a method that address cannot take. */
  setSplitShippingMethod?(
    cartId: string,
    key: string,
    shippingMethodId: string
  ): Promise<CartResponse>
  /** Back to one address: the split's addresses and methods are removed, the cart's own address stays. */
  removeShippingSplit?(cartId: string): Promise<CartResponse>
  addDiscountCode(
    cartId: string,
    code: string,
    options?: AddDiscountCodeOptions
  ): Promise<CartResponse>
  removeDiscountCode(
    cartId: string,
    discountCodeId: string
  ): Promise<CartResponse>
  /** The shopper's newest active cart of the language's store, never another store's. */
  getActiveCart(): Promise<CartResponse | null>
  /** Names `setCartFields` accepts from the shopper; the BFF checks every request against them. */
  readonly writableCartFields: readonly string[]
  setCartFields(
    cartId: string,
    fields: SetCartFieldsRequest['fields']
  ): Promise<CartResponse>
}

/** A payment to start on a cart: the provider's id, its amount, and the cart's latest attempt the caller saw. */
export type PaymentStart = {
  id: string
  amount: BasicPriceResponse
  after: string | undefined
}

/** One payment start: the provider's payment id and what the commerce side knows of it. */
export type PaymentAttempt = {
  id: string
  /** started: nothing confirmed yet; paid: confirmed, not refund due; refundDue: paid but never to be ordered */
  state: 'started' | 'paid' | 'refundDue'
}

export interface CartPaymentService {
  setPaymentMethod(
    cartId: string,
    request: SetPaymentMethodRequest
  ): Promise<CartResponse>
  /**
   * Records a new attempt on the cart: the provider's payment id and the amount (the cart's live total). Earlier
   * attempts stay on the cart. `after`: the id of the cart's latest attempt when the caller checked them (none:
   * undefined); ConflictException when that is no longer the latest, or another start races this one.
   * BadRequestException when no payment method is chosen.
   */
  startPayment(cartId: string, payment: PaymentStart): Promise<void>
  /** The cart's attempts, oldest first. */
  getPaymentAttempts(cartId: string): Promise<PaymentAttempt[]>
}

export interface CustomerService {
  getCurrentCustomer(): Promise<CustomerResponse>
  updateCustomer(
    updateCustomerRequest: UpdateCustomerRequest
  ): Promise<CustomerResponse>
  changeCustomerPassword(
    changeCustomerPasswordRequest: ChangeCustomerPasswordRequest
  ): Promise<void>
  changeCustomerEmail(
    changeCustomerEmailRequest: ChangeCustomerEmailRequest
  ): Promise<CustomerResponse>
}

export interface CustomerAddressService {
  getAddresses(): Promise<AddressesResponse>
  addAddress(addAddressRequest: AddAddressRequest): Promise<AddressResponse>
  updateAddress(
    updateAddressRequest: UpdateAddressRequest
  ): Promise<AddressResponse>
  deleteAddress(addressId: string): Promise<void>
  setDefaultShippingAddress(addressId: string): Promise<void>
  setDefaultBillingAddress(addressId: string): Promise<void>
}

/**
 * Finds or creates the commerce customer for a signed-in identity from an outside identity provider (a platform's
 * own sign-in hands its customer over instead). The external id is `<provider>|<subject>`.
 */
export interface CustomerLinkService {
  findByExternalId(externalId: string): Promise<{ id: string } | null>
  /** With whether that customer verified the e-mail: linking an unverified account is refused */
  findByEmail(
    email: string
  ): Promise<{ id: string; emailVerified: boolean } | null>
  /** For an unverified address, `identity.email` is a stand-in at `UNVERIFIED_EMAIL_DOMAIN`: store it as it is */
  create(identity: Identity, externalId: string): Promise<{ id: string }>
  attachExternalId(customerId: string, externalId: string): Promise<void>
  /**
   * At sign-in: what the guest (by its anonymous id) owns becomes the customer's, the guest cart included, joined to
   * the customer's active cart by `mergeGuestCart` (`@core/integration-kit`).
   */
  adoptGuest(anonymousId: string, customerId: string): Promise<void>
}

export interface LoginService {
  login(loginRequest: LoginRequest): Promise<SignInResult>
}

/**
 * Sign-in through a social provider, as an OAuth 2.0 / OpenID Connect redirect: the storefront sends the shopper to
 * `start`'s URL, the provider sends them back to `redirectUri` (a storefront page) with `state` and its answer, and
 * `complete` signs that answer in.
 */
export interface SocialSignInService {
  /** The providers offered, in the order shown; none shows no social sign-in */
  readonly providers: readonly SocialProvider[]
  /**
   * The provider's page for a sign-in (absolute, or a path relative to the BFF's own URL for a page the integration
   * serves on the BFF), and anything `complete` checks the answer with (a PKCE verifier, a nonce), which the BFF keeps,
   * encrypted, in the shopper's browser. A 4xx HttpException for a provider not declared.
   */
  start(request: {
    provider: string
    redirectUri: string
    state: string
  }): Promise<{ url: string; verifier?: string }>
  /**
   * The provider's answer (the query at `redirectUri`, the BFF checked `state`), signed in; refused with a 4xx
   * HttpException, also when the answer was used before. `link` answers the commerce customer the shop links the
   * identity to: a platform's own sign-in signs that one in and hands it over; any other one need not call it.
   */
  complete(
    request: {
      provider: string
      redirectUri: string
      params: Record<string, string>
      verifier?: string
    },
    link: (identity: Identity) => Promise<string>
  ): Promise<SignInResult>
}

/**
 * A platform's own sign-up gives the new account a copy of the guest's cart, for its first sign-in on any device; the
 * guest keeps theirs, merged into the copy at sign-in by `mergeGuestCart` (`@core/integration-kit`).
 */
export interface RegisterService {
  register(registerRequest: RegisterRequest): Promise<RegisterResponse>
}

export interface LogoutService {
  logout(logoutRequest: LogoutRequest): Promise<void>
}

export interface RefreshTokenService {
  refreshToken(
    refreshTokenRequest: RefreshTokenRequest
  ): Promise<RefreshTokenResponse>
}

export interface AnonymousSessionService {
  createAnonymousSession(): Promise<
    AnonymousSessionResponse & AnonymousSessionTokenFields
  >
}

export interface StoreConfigService {
  getStoreConfig(): Promise<PlatformStoreConfig>
}

export interface PageService {
  getPage(
    slug: string,
    locale: string,
    preview: boolean
  ): Promise<ContentPageResponse>
}

export interface LayoutService {
  getHeader(locale: string, preview?: boolean): Promise<HeaderResponse | null>
  getFooter(locale: string, preview?: boolean): Promise<FooterResponse | null>
}

export interface PaymentService {
  /** The methods the provider offers for the billing country, currency and amount, in its order; none is no error. */
  getPaymentMethods(query: PaymentMethodsQuery): Promise<PaymentMethodsResponse>
  /** A payment of `amount` (minor units of its currency) for the cart; the link hands the shopper to the provider's page. */
  createPayment(payment: {
    cartId: string
    amount: BasicPriceResponse
  }): Promise<{ paymentId: string; paymentLink: string }>
  /** The payment as the provider has it now. `params`: the query the provider returned with, if any. */
  getPaymentResult(
    paymentId: string,
    params?: Record<string, string>
  ): Promise<PaymentResult>
  /**
   * Closes a payment nobody paid (`open`), so its link can no longer pay: true once it is closed, false when the
   * provider refuses (it was paid meanwhile). Not a void or a refund.
   */
  cancelPayment(paymentId: string): Promise<boolean>
  /**
   * Gives a confirmed payment back in full, for a payment that ended in no order: voids an authorized one
   * (`cancelled`), refunds a paid one (`refunded`). Idempotent: asked again for the same payment (return and
   * notification, retries) it voids or refunds once and answers the same. A 4xx HttpException for a payment it does
   * not know (NotFoundException) or that is not paid or authorized; anything else may be asked again later. A payment
   * given back still reads as it was confirmed (`paid` or `authorized`) in getPaymentResult: the BFF reads it again
   * on a later return or notification, and any other status would tell the shopper the payment failed.
   */
  cancelOrRefundPayment(
    payment: ConfirmedPayment
  ): Promise<'cancelled' | 'refunded'>
}

/** A payment the payment integration confirmed: what the order records as the payment that paid it. */
export type ConfirmedPayment = {
  id: string
  amount: BasicPriceResponse
  status: 'paid' | 'authorized'
}

/** A confirmed payment that ended in no order, with the reason to keep, if it is one of those kept. */
export type RefusedPayment = ConfirmedPayment & { refused?: KeptRefusalReason }

/** A cart's order and the id of the payment that paid it (absent when the order recorded none). */
export type PaidOrder = { order: OrderResponse; paymentId?: string }

/**
 * Turns a paid cart into its order as the shop itself, without the shopper's session: the provider's confirmation
 * may arrive when the shopper is gone. Only for a cart the payment integration confirmed as paid.
 */
export interface PaidOrderService {
  /** The order made from the cart, if there is one already, with the payment that paid it. */
  findOrder(cartId: string): Promise<PaidOrder | null>
  /**
   * The cart's order, recording `payment` (the cart's attempt of that id) as the one that paid it, only if the cart's
   * total is still `payment.amount` (`isSameAmount`); null when it is not. The check and the order are one step: a
   * cart changed after the check is not ordered. ConflictException when the cart changed meanwhile or already has its
   * order. A refusal that will not change (cart gone, an order rule refused, no attempt of that id on the cart, an
   * attempt marked refund due) is a 4xx HttpException such as NotFoundException or UnprocessableEntityException;
   * anything else is retried. An attempt marked with a reason (`refused`) is refused with it in the response, whatever
   * the cart's total is now.
   */
  createOrder(
    cartId: string,
    payment: ConfirmedPayment
  ): Promise<OrderResponse | null>
  /**
   * Marks the cart's attempt of `payment.id` refund due, durably: it is never ordered after this, not even by an order
   * already being created. An attempt that ordered the cart (that order landed first) is left alone, and the cart's
   * order still names it. Repeating it changes nothing; an id with no attempt on the cart is left alone.
   * `payment.refused` is kept with the mark, for createOrder to answer; a repeated mark never changes it.
   */
  markRefundDue(cartId: string, payment: RefusedPayment): Promise<void>
  /**
   * Records that the payment integration gave `payment` back (`cancelOrRefundPayment` answered), settling its
   * refund-due mark; the attempt stays refund due. Repeating it changes nothing; an attempt not marked refund due is
   * left alone. ConflictException when the payment changed meanwhile.
   */
  markRefunded(cartId: string, payment: ConfirmedPayment): Promise<void>
}

export interface OrderService {
  getOrder(orderId: string): Promise<OrderResponse>
  /** Filters match the shown `orderNumber` and `orderState`, and `withReturns` an order with `returnItems`; `total` counts the filtered orders. */
  getOrders(request?: GetOrdersRequest): Promise<OrdersResponse>
  /**
   * Records the items as requested on the customer's own order (else NotFoundException), at `version` (else
   * ConflictException, which the BFF retries once after checking again); the BFF checks the items first.
   */
  createReturn(
    orderId: string,
    version: number,
    request: CreateReturnRequest
  ): Promise<OrderResponse>
}

export interface WishlistService {
  getWishlist(
    wishlistId: string,
    page?: number,
    limit?: number
  ): Promise<WishlistResponse>
  getOrCreateWishlist(): Promise<WishlistResponse>
  addToWishlist(
    wishlistId: string,
    request: AddToWishlistRequest
  ): Promise<WishlistResponse>
  removeFromWishlist(
    wishlistId: string,
    request: RemoveFromWishlistRequest
  ): Promise<WishlistResponse>
}

export interface ConfirmEmailService {
  confirmEmail(
    confirmEmailRequest: ConfirmEmailRequest
  ): Promise<ConfirmEmailResponse>
}

export interface GenerateEmailTokenService {
  generateEmailToken(
    generateEmailTokenRequest: GenerateEmailTokenRequest
  ): Promise<GenerateEmailTokenResponse>
}

export interface ForgotPasswordService {
  forgotPassword(
    forgotPasswordRequest: ForgotPasswordRequest
  ): Promise<ForgotPasswordResponse>
}

export interface ResetPasswordService {
  resetPassword(
    resetPasswordRequest: ResetPasswordRequest
  ): Promise<ResetPasswordResponse>
}

// All main services record - add new services here and they'll be available to all providers
export interface AllServices {
  productService: ProductService
  productCollectionService: ProductCollectionService
  productSearchService: ProductSearchService
  navigationService: NavigationService
  cartService: CartService
  cartPaymentService: CartPaymentService
  storeConfigService: StoreConfigService
  paymentService: PaymentService
  customerService: CustomerService
  customerAddressService: CustomerAddressService
  customerLinkService: CustomerLinkService
  orderService: OrderService
  paidOrderService: PaidOrderService
  wishlistService: WishlistService
  pageService: PageService
  layoutService: LayoutService
  searchService: SearchProvider
}

// All auth services record - add new auth services here and they'll be available to all providers
export interface AllAuthServices {
  loginService: LoginService
  registerService: RegisterService
  logoutService: LogoutService
  refreshTokenService: RefreshTokenService
  anonymousSessionService: AnonymousSessionService
  confirmEmailService: ConfirmEmailService
  generateEmailTokenService: GenerateEmailTokenService
  forgotPasswordService: ForgotPasswordService
  resetPasswordService: ResetPasswordService
  /** Absent: the sign-in offers no social provider */
  socialSignInService?: SocialSignInService
}

// Base service provider interface - modules can extend this with Pick to select which services they support
export interface BaseServiceProvider<
  T extends Partial<AllServices> = AllServices,
> {
  getServices(): T
}

// Base auth service provider interface - modules can extend this with Pick to select which services they support
export interface BaseAuthServiceProvider<
  T extends Partial<AllAuthServices> = AllAuthServices,
> {
  getAuthServices(): T
}
