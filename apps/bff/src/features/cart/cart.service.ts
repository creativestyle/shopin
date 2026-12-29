import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import type { CartResponse } from '@core/contracts/cart/cart'
import {
  CartFieldsError,
  CartVersionConflictError,
  DiscountCodeError,
  ShippingSplitError,
} from '@core/contracts/cart/cart'
import type {
  AddToCartRequest,
  UpdateCartItemRequest,
  RemoveCartItemRequest,
  SetBillingAddressRequest,
  SetShippingAddressRequest,
  ApplyDiscountCodeRequest,
  RemoveDiscountCodeRequest,
  SetCartFieldsRequest,
  SetShippingSplitRequest,
  SetSplitShippingMethodRequest,
} from '@core/contracts/cart/cart'
import { FrontendSafeException } from '../../common/errors/frontend-safe.exception'
import type {
  ShippingMethodsResponse,
  SetShippingMethodRequest,
} from '@core/contracts/cart/shipping-method'
import type {
  CartLineInput,
  GetCartOptions,
} from '@core/contracts/core/data-source-interfaces'
import { CartIdService } from '../cart-id/cart-id.service'
import { CartVersionService } from '../cart-id/cart-version.service'
import { TokenProvider } from '../../common/token-management/token-provider'
import { TokenStorageService } from '../../common/token-management/token-storage.service'
import { BaseAuthenticatedService } from '../auth/base-authenticated.service'

function toSplitRefusal(error: unknown): never {
  throw error instanceof ShippingSplitError
    ? new FrontendSafeException(error.reason)
    : error
}

@Injectable()
export class CartService extends BaseAuthenticatedService {
  constructor(
    dataSourceFactory: DataSourceFactory,
    private readonly cartIdService: CartIdService,
    tokenProvider: TokenProvider,
    tokenStorageService: TokenStorageService,
    // Absent where a test builds the service by hand: no version is then remembered
    @Optional() private readonly cartVersion?: CartVersionService
  ) {
    super(tokenProvider, tokenStorageService, dataSourceFactory)
  }

  /** The cart as answered, its version kept for the next update. */
  private remembered(cart: CartResponse): CartResponse {
    this.cartVersion?.remember(cart)
    return cart
  }

  /** The options of an update that needs only the cart's version: none when the version is not remembered. */
  private atKnownVersion(cartId: string): [{ knownVersion: number }] | [] {
    const knownVersion = this.cartVersion?.known(cartId)
    return knownVersion === undefined ? [] : [{ knownVersion }]
  }

  async getCart(options?: GetCartOptions): Promise<CartResponse | null> {
    const cartId = await this.getCartId()
    if (!cartId) {
      return null
    }

    const cartService = this.getCartService()
    try {
      return this.remembered(await cartService.getCart(cartId, options))
    } catch (error) {
      // Stale id (e.g. mock cart lost on BFF restart): drop it so a new cart is created
      if (error instanceof NotFoundException) {
        await this.clearCartId()
        return null
      }
      throw error
    }
  }

  async getOrCreateCart(): Promise<CartResponse> {
    const cart = await this.getCart()
    if (cart) {
      return cart
    }
    return await this.createCart()
  }

  async createCart(): Promise<CartResponse> {
    await this.ensureSession()

    const cartService = this.getCartService()
    const cart = await cartService.createCart()

    await this.setCartId(cart.id)

    return this.remembered(cart)
  }

  async addToCart(request: AddToCartRequest): Promise<CartResponse> {
    return this.withCartId((cartId) =>
      this.getCartService().addToCart(
        cartId,
        request.productId,
        request.variantId,
        request.quantity,
        { expectedVersion: request.version }
      )
    )
  }

  /** All lines in one cart update, or none of them. */
  async addLineItems(items: CartLineInput[]): Promise<CartResponse> {
    return this.withCartId((cartId) =>
      this.getCartService().addLineItems(cartId, items)
    )
  }

  /** Quantity 0 removes the line. */
  async updateCartItem(request: UpdateCartItemRequest): Promise<CartResponse> {
    if (request.quantity === 0) {
      return this.removeCartItem(request)
    }
    return this.withCartId(
      (cartId) =>
        this.getCartService().updateCartItem(
          cartId,
          request.lineItemId,
          request.quantity,
          { expectedVersion: request.version }
        ),
      { retry: false }
    )
  }

  async removeCartItem(request: RemoveCartItemRequest): Promise<CartResponse> {
    return this.withCartId(
      (cartId) =>
        this.getCartService().removeCartItem(cartId, request.lineItemId, {
          ...this.atKnownVersion(cartId)[0],
          expectedVersion: request.version,
        }),
      { retry: false }
    )
  }

  async setBillingAddress(
    request: SetBillingAddressRequest
  ): Promise<CartResponse> {
    return this.withCartId((cartId) =>
      this.getCartService().setBillingAddress(
        cartId,
        request,
        ...this.atKnownVersion(cartId)
      )
    )
  }

  async setShippingAddress(
    request: SetShippingAddressRequest
  ): Promise<CartResponse> {
    return this.withCartId((cartId) =>
      this.getCartService().setShippingAddress(cartId, request)
    )
  }

  async getShippingMethods(
    splitKey?: string
  ): Promise<ShippingMethodsResponse> {
    const cartId = await this.getCartId()
    if (!cartId) {
      return { shippingMethods: [] }
    }
    try {
      return await this.getCartService().getShippingMethods(cartId, splitKey)
    } catch (error) {
      if (await this.isStaleCartError(error, cartId)) {
        await this.clearCartId()
        return { shippingMethods: [] }
      }
      throw error
    }
  }

  async setShippingMethod(
    request: SetShippingMethodRequest
  ): Promise<CartResponse> {
    return this.withCartId((cartId) =>
      this.getCartService().setShippingMethod(cartId, request)
    )
  }

  /** The cart to several addresses; refused as `notSplittable` by an integration or a cart that cannot. */
  async setShippingSplit(
    request: SetShippingSplitRequest
  ): Promise<CartResponse> {
    const { setShippingSplit } = this.splitPort()
    // Line ids name this cart's lines: a new cart has none of them
    return this.withCartId(
      (cartId) => setShippingSplit(cartId, request.shipping),
      { retry: false }
    ).catch(toSplitRefusal)
  }

  async setSplitShippingMethod(
    request: SetSplitShippingMethodRequest
  ): Promise<CartResponse> {
    const { setSplitShippingMethod } = this.splitPort()
    return this.withCartId(
      (cartId) =>
        setSplitShippingMethod(cartId, request.key, request.shippingMethodId),
      { retry: false }
    ).catch(toSplitRefusal)
  }

  async removeShippingSplit(): Promise<CartResponse> {
    const { removeShippingSplit } = this.splitPort()
    return this.withCartId((cartId) => removeShippingSplit(cartId), {
      retry: false,
    }).catch(toSplitRefusal)
  }

  /** The port's split methods, bound; all three or none. */
  private splitPort() {
    const port = this.getCartService()
    const { setShippingSplit, setSplitShippingMethod, removeShippingSplit } =
      port
    if (!setShippingSplit || !setSplitShippingMethod || !removeShippingSplit) {
      throw new FrontendSafeException('notSplittable')
    }
    return {
      setShippingSplit: setShippingSplit.bind(port),
      setSplitShippingMethod: setSplitShippingMethod.bind(port),
      removeShippingSplit: removeShippingSplit.bind(port),
    }
  }

  /** Single-code rule is enforced here too, since this endpoint is callable directly. */
  async applyDiscountCode(
    request: ApplyDiscountCodeRequest
  ): Promise<CartResponse> {
    const cartId = await this.getOrCreateCartId()
    try {
      return await this.checkAndAddDiscountCode(cartId, request.code)
    } catch (error) {
      if (!(error instanceof CartVersionConflictError)) {
        throw error
      }
    }
    // The cart changed since the check; re-run it once against the new state.
    try {
      return await this.checkAndAddDiscountCode(cartId, request.code)
    } catch (error) {
      if (error instanceof CartVersionConflictError) {
        throw new ConflictException()
      }
      throw error
    }
  }

  private async checkAndAddDiscountCode(
    cartId: string,
    code: string
  ): Promise<CartResponse> {
    const cartService = this.getCartService()

    const cart = await cartService.getCart(cartId)
    if (cart.discountCodes?.some((entry) => entry.applied)) {
      throw new FrontendSafeException('alreadyApplied')
    }

    // Stale codes are replaced, not kept: CT would reapply them once the cart matches again.
    const staleCodeIds = (cart.discountCodes ?? []).map((entry) => entry.id)

    try {
      // The checked version makes check and write atomic: a parallel apply gets a conflict.
      return this.remembered(
        await cartService.addDiscountCode(cartId, code, {
          replaceDiscountCodeIds: staleCodeIds,
          expectedVersion: cart.version,
        })
      )
    } catch (error) {
      if (error instanceof DiscountCodeError) {
        throw new FrontendSafeException(error.reason)
      }
      throw error
    }
  }

  async removeDiscountCode(
    request: RemoveDiscountCodeRequest
  ): Promise<CartResponse> {
    const cartId = await this.getOrCreateCartId()
    const cartService = this.getCartService()
    return this.remembered(
      await cartService.removeDiscountCode(
        cartId,
        request.discountCodeId,
        ...this.atKnownVersion(cartId)
      )
    )
  }

  /** The one guard for every integration: the shopper writes only the fields it declares writable. */
  async setCartFields(request: SetCartFieldsRequest): Promise<CartResponse> {
    const cartService = this.getCartService()
    const writable = new Set(cartService.writableCartFields)
    if (Object.keys(request.fields).some((name) => !writable.has(name))) {
      throw new FrontendSafeException('notWritable')
    }
    return this.withCartId((cartId) =>
      cartService.setCartFields(cartId, request.fields)
    ).catch((error: unknown) => {
      throw error instanceof CartFieldsError
        ? new FrontendSafeException(error.reason)
        : error
    })
  }

  /**
   * Clear cart ID cookie (used when order already exists)
   */
  async clearCartId(): Promise<void> {
    const isLoggedIn = await this.isLoggedIn()
    if (isLoggedIn) {
      await this.cartIdService.deleteLoggedInCartId()
    } else {
      await this.cartIdService.deleteGuestCartId()
    }
  }

  /**
   * Setup cart after user login.
   * Gets the active cart for the logged-in user if it exists,
   * deletes the guest cart cookie if it existed, and sets the logged-in cart ID.
   * @param guestCartId - Optional guest cart ID to delete after login
   */
  async setupCartAfterLogin(guestCartId?: string): Promise<void> {
    if (guestCartId) {
      await this.cartIdService.deleteGuestCartId()
    }

    const cartService = this.getCartService()
    const activeCart = await cartService.getActiveCart()

    if (activeCart) {
      await this.cartIdService.setLoggedInCartId(this.remembered(activeCart).id)
    }
  }

  /**
   * Get cart ID from cart ID service, or create a new cart if none exists.
   * This method does not fetch the full cart, only gets/creates the cart ID.
   */
  async getOrCreateCartId(): Promise<string> {
    const cartId = await this.getCartId()
    if (cartId) {
      return cartId
    }

    return (await this.createCart()).id
  }

  /**
   * Gets the current cart ID (logged-in or guest).
   * For logged-in users with no cached cart ID, falls back to discovering the active cart
   * from CT — this handles the case where the user logged in from a different currency/language.
   * @returns Cart ID or undefined if none exists
   */
  private async getCartId(): Promise<string | undefined> {
    const isLoggedIn = await this.isLoggedIn()

    if (isLoggedIn) {
      const cartId = await this.cartIdService.getLoggedInCartId()
      if (cartId) {
        return cartId
      }

      const cartService = this.getCartService()
      const activeCart = await cartService.getActiveCart()
      if (activeCart) {
        await this.cartIdService.setLoggedInCartId(activeCart.id)
        return this.remembered(activeCart).id
      }

      return undefined
    }

    return await this.cartIdService.getGuestCartId()
  }

  /**
   * Sets the cart ID in the appropriate cookie based on login status
   */
  private async setCartId(cartId: string): Promise<void> {
    const isLoggedIn = await this.isLoggedIn()
    if (isLoggedIn) {
      await this.cartIdService.setLoggedInCartId(cartId)
    } else {
      await this.cartIdService.setGuestCartId(cartId)
    }
  }

  /** On a stale cart id: new cart, then retry once (or return it empty when `retry: false`). A cart changed since the version the caller read: 409. */
  private async withCartId(
    operation: (cartId: string) => Promise<CartResponse>,
    { retry = true }: { retry?: boolean } = {}
  ): Promise<CartResponse> {
    const cartId = await this.getOrCreateCartId()
    try {
      const updated = await operation(cartId).catch(async (error: unknown) => {
        if (!(await this.isStaleCartError(error, cartId))) {
          throw error
        }
        await this.clearCartId()
        const cart = await this.createCart()
        return retry ? await operation(cart.id) : cart
      })
      return this.remembered(updated)
    } catch (error) {
      throw error instanceof CartVersionConflictError
        ? new ConflictException()
        : error
    }
  }

  private async isStaleCartError(
    error: unknown,
    cartId: string
  ): Promise<boolean> {
    if (!(error instanceof NotFoundException)) {
      return false
    }
    try {
      await this.getCartService().getCart(cartId, { withInventory: false })
      return false
    } catch (lookupError) {
      if (lookupError instanceof NotFoundException) {
        return true
      }
      throw lookupError
    }
  }

  /**
   * Gets the cart service from the data source factory
   */
  private getCartService() {
    return this.dataSourceFactory.getServices().cartService
  }
}
