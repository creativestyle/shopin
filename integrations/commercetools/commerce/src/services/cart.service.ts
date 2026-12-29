import {
  BadRequestException,
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  Optional,
  Scope,
} from '@nestjs/common'
import type { ProductProjection } from '@commercetools/platform-sdk'
import { LANGUAGE_TOKEN } from '@core/i18n'
import { resolveCurrencyFromLanguage } from '@core/i18n/currency-utils'
import { CommercetoolsStores } from '../config/stores'
import { resolveCountryFromLanguage } from '@core/i18n/language-tag-utils'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type {
  CartFields,
  CartResponse,
  SetCartFieldsRequest,
  SetBillingAddressRequest,
  SetShippingAddressRequest,
  SplitShippingRequest,
} from '@core/contracts/cart/cart'
import {
  CartFieldsError,
  CartResponseSchema,
  CartVersionConflictError,
  DiscountCodeError,
  InsufficientStockError,
  LineItemNotSoldError,
  ShippingSplitError,
} from '@core/contracts/cart/cart'
import { isOverAssigned } from '@core/contracts/cart/shipping-split'
import { MAX_PARALLEL_CALLS } from '@config/constants'
import { mapCapped } from '@core/integration-kit'
import type {
  AddDiscountCodeOptions,
  CartLineInput,
  CartWriteOptions,
  GetCartOptions as ContractGetCartOptions,
} from '@core/contracts/core/data-source-interfaces'
import type {
  ShippingMethodsResponse,
  SetShippingMethodRequest,
} from '@core/contracts/cart/shipping-method'
import { UserClientService } from '../client/user-client.service'
import {
  ServerClientService,
  isConcurrentModificationError,
  mayHaveLanded,
  type Client,
} from '@integrations/commercetools-core'
import { mapCartToResponse, type LineItemProducts } from '../mappers/cart'
import { fetchLineItemProducts } from '../helpers/line-item-products'
import { CART_TYPE_KEY, cartFields } from '../cart-fields'
import { mapShippingMethodsToResponse } from '../mappers/shipping-method'
import {
  findRejectedDiscountCode,
  toDiscountCodeError,
} from '../helpers/discount-code'
import {
  CartApiResponseSchema,
  DISCOUNT_EXPAND,
  type CartApiResponse,
} from '../schemas/cart'
import { isNotFoundError } from '../helpers/is-not-found-error'
import { isProductNotSoldError } from '../helpers/is-product-not-sold-error'
import { offeredVariants } from '../helpers/assortment'
import { toMaxQuantity, variantStock } from '../helpers/variant-stock'
import { fetchStockByKey, toStockKey } from '../helpers/inventory-stock'
import {
  CartUpdateActionSchema,
  ShopCartUpdateActionSchema,
  type CartUpdateAction,
  type ShopCartUpdateAction,
} from '../schemas/cart-update-action'
import { CartShippingMode } from '../config/shipping-mode'
import {
  CartInventoryMode,
  resolveInventoryMode,
} from '../config/inventory-mode'
import {
  currentEntries,
  rebuildShipping,
  retargetLines,
  singleEntry,
  type ShippingEntry,
} from '../helpers/multiple-shipping'
import { SINGLE_SHIPPING_KEY } from '../mappers/cart-shipping'

interface GetCartOptions extends ContractGetCartOptions {
  expand?: string[]
}

/** What offeredVariantId sends at once for one line */
const CALLS_PER_LINE = 3

/**
 * A cart version the shop read itself; `reread` reads it again, checking what the write depends on.
 * `remembered`: another call or request came after that read, so the cart may have moved before this write.
 */
interface KnownCartVersion {
  version: number
  reread?: () => Promise<number | undefined>
  remembered?: boolean
}

const remembered = (version?: number): KnownCartVersion | undefined =>
  version === undefined ? undefined : { version, remembered: true }

/** Every line in full, as a `Multiple` cart's one address takes them. */
function allLines(cart: CartApiResponse) {
  return (cart.lineItems ?? []).map(({ id, quantity }) => ({
    lineItemId: id,
    quantity,
  }))
}

function removeDiscountCodeAction(id: string): CartUpdateAction {
  return {
    action: 'removeDiscountCode',
    discountCode: { typeId: 'discount-code', id },
  }
}

const ADDRESS_FIELDS = [
  'salutation',
  'firstName',
  'lastName',
  'streetName',
  'streetNumber',
  'additionalStreetInfo',
  'postalCode',
  'city',
  'country',
  'email',
] as const

function sameAddress(
  a: Partial<Record<(typeof ADDRESS_FIELDS)[number], string>>,
  b: Partial<Record<(typeof ADDRESS_FIELDS)[number], string>>
): boolean {
  return ADDRESS_FIELDS.every((field) => (a[field] ?? '') === (b[field] ?? ''))
}

function toVariantNumber(variantId?: string): number | undefined {
  const parsed = Number.parseInt(variantId?.trim() ?? '', 10)
  return Number.isNaN(parsed) ? undefined : parsed
}

@Injectable({ scope: Scope.REQUEST })
export class CartService {
  private static readonly CART_EXPAND = [
    'lineItems[*].variant',
    'paymentInfo.payments[*]',
    // Required to read the shopper-facing code; CT returns only a reference id otherwise.
    'discountCodes[*].discountCode',
    ...DISCOUNT_EXPAND,
  ] satisfies string[]

  constructor(
    private readonly userClientService: UserClientService,
    private readonly serverClientService: ServerClientService,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    private readonly stores: CommercetoolsStores,
    // Absent where a test builds the service by hand: carts are then created in `Single` mode
    @Optional() private readonly shippingMode?: CartShippingMode,
    // Absent where a test builds the service by hand: carts are then created in the default mode (`ReserveOnOrder`)
    @Optional() private readonly inventoryMode?: CartInventoryMode
  ) {}

  get writableCartFields() {
    return cartFields.writable
  }

  private async getCurrentLanguage(): Promise<string> {
    return this.languageProvider.getCurrentLanguage()
  }

  private async getClient() {
    return this.userClientService.getClient()
  }

  private inStore(client: Client) {
    const language = this.languageProvider.getCurrentLanguage()
    return client.inStoreKeyWithStoreKeyValue({
      storeKey: this.stores.storeKey(language),
    })
  }

  /** The shopper's carts of the language's Store: commercetools answers 404 for a cart of another Store, or of none. */
  async myCarts() {
    return this.inStore(await this.getClient())
      .me()
      .carts()
  }

  private async updateCartWithAction(
    cartId: string,
    actionData: unknown,
    withInventory = false,
    expectedVersion?: number,
    known?: KnownCartVersion
  ): Promise<CartResponse> {
    try {
      return await this.updateCartWithActions(
        cartId,
        [actionData],
        withInventory,
        expectedVersion,
        known
      )
    } catch (error) {
      // Only a version the caller read is theirs to hear about
      if (
        expectedVersion !== undefined &&
        isConcurrentModificationError(error)
      ) {
        throw new CartVersionConflictError()
      }
      throw error
    }
  }

  private async getCartVersion(cartId: string): Promise<number> {
    return (await this.getRawCart(cartId)).version
  }

  private async getRawCart(
    cartId: string,
    expand?: string[]
  ): Promise<CartApiResponse> {
    const carts = await this.myCarts()
    try {
      const response = await carts
        .withId({ ID: cartId })
        .get(expand && { queryArgs: { expand } })
        .execute()

      return CartApiResponseSchema.parse(response.body)
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new NotFoundException(`Cart not found: ${cartId}`)
      }
      throw error
    }
  }

  private async processCartResponse(
    responseBody: unknown,
    currentLanguage: string,
    withInventory = false
  ): Promise<CartResponse> {
    return this.mapCart(
      CartApiResponseSchema.parse(responseBody),
      currentLanguage,
      withInventory
    )
  }

  /** The cart as the shop sees it: its lines' products read alongside their stock. */
  async mapCart(
    apiCart: CartApiResponse,
    currentLanguage: string,
    withInventory = false
  ): Promise<CartResponse> {
    const [products, maxQuantities] = await Promise.all([
      this.getLineItemProducts(apiCart),
      withInventory ? this.getMaxQuantities(apiCart) : undefined,
    ])
    const cart = mapCartToResponse(apiCart, currentLanguage, products)
    return CartResponseSchema.parse(
      maxQuantities?.size
        ? {
            ...cart,
            lineItems: cart.lineItems.map((item) => {
              const maxQuantity = maxQuantities.get(item.id)
              return maxQuantity === undefined ? item : { ...item, maxQuantity }
            }),
          }
        : cart
    )
  }

  // Only labels the lines' variants, so a failed read leaves them out rather than failing the cart
  private async getLineItemProducts(
    apiCart: CartApiResponse
  ): Promise<LineItemProducts | undefined> {
    try {
      return await fetchLineItemProducts(
        this.serverClientService.getClient(),
        apiCart
      )
    } catch (error) {
      Logger.warn(
        'Failed to fetch the products of cart line items',
        error,
        CartService.name
      )
      return undefined
    }
  }

  /** Each line's quantity cap by line item id, from its stock */
  private async getMaxQuantities(
    apiCart: CartApiResponse
  ): Promise<Map<string, number> | undefined> {
    const stockKeyByLineItemId = new Map<string, string>()
    const skus = new Set<string>()

    for (const item of apiCart.lineItems ?? []) {
      const sku = item.variant?.sku
      const inventoryMode = item.inventoryMode ?? apiCart.inventoryMode
      if (!sku || inventoryMode == null || inventoryMode === 'None') {
        continue
      }
      skus.add(sku)
      stockKeyByLineItemId.set(item.id, toStockKey(sku, item.supplyChannel?.id))
    }

    if (skus.size === 0) {
      return undefined
    }

    try {
      const stockByKey = await fetchStockByKey(
        this.serverClientService.getClient(),
        [...skus]
      )
      const maxQuantities = new Map<string, number>()
      for (const [lineItemId, stockKey] of stockKeyByLineItemId) {
        const availableQuantity = stockByKey.get(stockKey)
        if (availableQuantity != null) {
          maxQuantities.set(lineItemId, toMaxQuantity(availableQuantity))
        }
      }
      return maxQuantities
    } catch (error) {
      Logger.warn(
        'Failed to fetch inventory for cart line items',
        error,
        CartService.name
      )
      return undefined
    }
  }

  /**
   * Returns the raw CT response so callers can read fields the mapped shape drops. Without `expectedVersion`, a
   * version conflict is sent once more with the current version. A write that failed without a usable answer is read
   * before it is repeated: a version moved past the one sent means it landed (pinned or remembered: the first error,
   * since another write may have moved it); the same version means it did not, and it is sent once more.
   */
  private async updateCartWithActionsRaw(
    cartId: string,
    actionsData: unknown[],
    expectedVersion?: number,
    known?: KnownCartVersion
  ): Promise<unknown> {
    const carts = await this.myCarts()

    const cartVersion =
      expectedVersion ?? known?.version ?? (await this.getCartVersion(cartId))

    // Then a moved cart does not show that this write landed
    const mayBeOld = expectedVersion !== undefined || known?.remembered

    const validatedActions = actionsData.map((actionData) =>
      CartUpdateActionSchema.parse(actionData)
    )

    const send = async (version: number) =>
      (
        await carts
          .withId({ ID: cartId })
          .post({
            body: { version, actions: validatedActions },
            queryArgs: { expand: CartService.CART_EXPAND },
          })
          .execute()
      ).body

    try {
      return await send(cartVersion)
    } catch (error) {
      if (
        expectedVersion === undefined &&
        isConcurrentModificationError(error)
      ) {
        return send(
          (await known?.reread?.()) ?? (await this.getCartVersion(cartId))
        )
      }
      if (!mayHaveLanded(error)) {
        throw error
      }
      const read = await this.getRawCart(cartId, CartService.CART_EXPAND).catch(
        () => {
          throw error
        }
      )
      if (read.version === cartVersion) {
        // Our first write may land late and refuse this one: unpinned, a moved version reads as landed here too;
        // pinned or remembered, the first error, as below, since another write may have moved it
        return send(cartVersion).catch((repeatError: unknown) => {
          if (!isConcurrentModificationError(repeatError)) {
            throw repeatError
          }
          if (mayBeOld) {
            throw error
          }
          return this.getRawCart(cartId, CartService.CART_EXPAND)
        })
      }
      if (mayBeOld) {
        throw error
      }
      return read
    }
  }

  /**
   * `expectedVersion`: the version the caller read, so a cart written to since then is refused (409). `known`: one the
   * shop has already, sent first without pinning, to spare a read; a conflict is sent once more at the version read
   * then.
   */
  async updateCartWithActions(
    cartId: string,
    actionsData: unknown[],
    withInventory = false,
    expectedVersion?: number,
    known?: KnownCartVersion
  ): Promise<CartResponse> {
    const currentLanguage = await this.getCurrentLanguage()
    const responseBody = await this.updateCartWithActionsRaw(
      cartId,
      actionsData,
      expectedVersion,
      known
    )
    return this.processCartResponse(
      responseBody,
      currentLanguage,
      withInventory
    )
  }

  async getCart(
    cartId: string,
    {
      expand = CartService.CART_EXPAND,
      withInventory = true,
      recalculate = false,
    }: GetCartOptions = {}
  ): Promise<CartResponse> {
    const currentLanguage = await this.getCurrentLanguage()
    const carts = await this.myCarts()
    let body
    try {
      const response = await carts
        .withId({ ID: cartId })
        .get({
          queryArgs: {
            expand,
          },
        })
        .execute()
      body = response.body
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new NotFoundException(`Cart not found: ${cartId}`)
      }
      throw error
    }
    if (recalculate && body.cartState !== 'Ordered') {
      body = (await this.recalculate(
        cartId,
        CartApiResponseSchema.parse(body)
      )) as typeof body
    }
    // An ordered cart stays readable in commercetools; for the shop it is gone, so the next one starts fresh.
    // Read again after a recalculation: the cart may have been ordered in between.
    if (body.cartState === 'Ordered') {
      throw new NotFoundException(`Cart already ordered: ${cartId}`)
    }
    return this.processCartResponse(body, currentLanguage, withInventory)
  }

  /**
   * CT re-evaluates prices and code states only on a write; idempotent, so one retry after a conflict, or after a
   * write that may have landed, is safe. A `Multiple` cart's line targets are brought up to date in the same write
   * (retargetLines), so a target a line write left out is in place before payment.
   */
  private async recalculate(cartId: string, cart: CartApiResponse) {
    const actions = (read: CartApiResponse) => [
      { action: 'recalculate' },
      ...retargetLines(read),
    ]
    try {
      return await this.updateCartWithActionsRaw(
        cartId,
        actions(cart),
        cart.version
      )
    } catch (error) {
      if (!isConcurrentModificationError(error) && !mayHaveLanded(error)) {
        throw error
      }
    }
    try {
      // Pinned to the version read now, so the write's own conflict repeat adds no third try
      const fresh = await this.getRawCart(cartId)
      return await this.updateCartWithActionsRaw(
        cartId,
        actions(fresh),
        fresh.version
      )
    } catch (error) {
      throw isConcurrentModificationError(error)
        ? new CartVersionConflictError()
        : error
    }
  }

  async createCart(): Promise<CartResponse> {
    const currentLanguage = await this.getCurrentLanguage()
    const currency = resolveCurrencyFromLanguage(currentLanguage)
    const country = resolveCountryFromLanguage(currentLanguage)
    // Before the cart is made, so a key that names no Store fails naming the key and the language; a read that fails
    // otherwise leaves it to the cart call
    await this.stores.getStore(currentLanguage, true).catch((error) => {
      if (isNotFoundError(error.cause)) {
        throw error
      }
    })
    const carts = await this.myCarts()

    const response = await carts
      .post({
        body: {
          currency,
          country,
          inventoryMode:
            this.inventoryMode?.mode ?? resolveInventoryMode(undefined),
          shippingMode: this.shippingMode?.mode ?? 'Single',
        },
      })
      .execute()

    return this.processCartResponse(response.body, currentLanguage)
  }

  async addToCart(
    cartId: string,
    productId: string,
    variantId?: string,
    quantity?: number,
    { expectedVersion }: CartWriteOptions = {}
  ): Promise<CartResponse> {
    const line = { productId, variantId, quantity: quantity ?? 1 }
    const language = await this.getCurrentLanguage()
    let product: Promise<ProductProjection | undefined> | undefined
    const readProduct = () => (product ??= this.publishedProduct(productId))
    // Before the stock check, so a variant outside the assortment is refused as not sold
    const offeredId = await this.offeredVariantId(
      language,
      productId,
      toVariantNumber(variantId),
      readProduct
    )
    const checkStock = () =>
      this.checkStock(cartId, readProduct, offeredId, line.quantity)
    const readVersion = await checkStock()
    // A conflict may be another add of the variant: its stock is checked again before the add is sent once more
    return this.sendLineItems(
      cartId,
      language,
      [line],
      [offeredId],
      expectedVersion,
      readVersion === undefined
        ? undefined
        : { version: readVersion, reread: checkStock }
    )
  }

  /** The published product; undefined when there is none (the add refuses it). */
  private async publishedProduct(
    productId: string
  ): Promise<ProductProjection | undefined> {
    return this.serverClientService
      .getClient()
      .productProjections()
      .withId({ ID: productId })
      .get({ queryArgs: { staged: false } })
      .execute()
      .then(
        ({ body }) => body,
        (error: unknown) => {
          if (isNotFoundError(error)) {
            return undefined
          }
          throw error
        }
      )
  }

  /**
   * InsufficientStockError past the variant's stock (no id: the master), cart lines counted: commercetools does not
   * refuse it in TrackOnly mode, so the shop does. Answers the cart version it read, if it read the cart.
   */
  private async checkStock(
    cartId: string,
    readProduct: () => Promise<ProductProjection | undefined>,
    variantId: number | undefined,
    added: number
  ): Promise<number | undefined> {
    const product = await readProduct()
    // An unknown product or variant is left for the add to refuse
    const variant =
      variantId === undefined
        ? product?.masterVariant
        : [product?.masterVariant, ...(product?.variants ?? [])].find(
            (v) => v?.id === variantId
          )
    const available = variantStock(variant)
    if (!product || !variant || available === undefined) {
      return
    }
    const refused = new InsufficientStockError(toMaxQuantity(available))
    // Past the stock on its own: refused without reading the cart
    if (added > available) {
      throw refused
    }
    const cart = await this.getRawCart(cartId)
    const inCart = (cart.lineItems ?? [])
      .filter((line) => line.productId === product.id)
      .filter((line) => line.variant?.id === variant.id)
      .reduce((sum, line) => sum + line.quantity, 0)
    if (inCart + added > available) {
      throw refused
    }
    // The version the add is sent at first, so the cart is not read again
    return cart.version
  }

  /** One update of an addLineItem per line: commercetools applies all of them or none. */
  async addLineItems(
    cartId: string,
    items: CartLineInput[],
    { expectedVersion }: CartWriteOptions = {}
  ): Promise<CartResponse> {
    const language = await this.getCurrentLanguage()
    return this.sendLineItems(
      cartId,
      language,
      items,
      mapCapped(
        items,
        Math.floor(MAX_PARALLEL_CALLS / CALLS_PER_LINE),
        ({ productId, variantId }) =>
          this.offeredVariantId(language, productId, toVariantNumber(variantId))
      ),
      expectedVersion
    )
  }

  /** The addLineItem update of `items`, each with the variant of `variantIds` at its index. */
  private async sendLineItems(
    cartId: string,
    language: string,
    items: CartLineInput[],
    variantIds: (number | undefined)[] | Promise<(number | undefined)[]>,
    expectedVersion: number | undefined,
    known?: KnownCartVersion
  ): Promise<CartResponse> {
    // Priced like the product page: by the store's distribution channel. A line keeps its channel for the
    // cart's life, so an unreadable store fails the add rather than adding a line without one
    const [{ priceChannel }, offeredIds] = await Promise.all([
      this.stores.priceSelection(language, { required: true }),
      variantIds,
    ])
    const actions = items.map(
      ({ productId, quantity }, index): CartUpdateAction => ({
        action: 'addLineItem',
        productId,
        variantId: offeredIds[index],
        quantity,
        ...(priceChannel && {
          distributionChannel: { typeId: 'channel', id: priceChannel },
        }),
      })
    )

    const body = await this.updateCartWithActionsRaw(
      cartId,
      actions,
      expectedVersion,
      known
    ).catch((error: unknown) => {
      if (isProductNotSoldError(error)) {
        throw new LineItemNotSoldError({ cause: error })
      }
      // Only a version the caller read is theirs to hear about, as in updateCartWithAction
      if (
        expectedVersion !== undefined &&
        isConcurrentModificationError(error)
      ) {
        throw new CartVersionConflictError()
      }
      throw error
    })
    // A `Multiple` cart shipping to one address sends the new items there too
    const retarget = retargetLines(CartApiResponseSchema.parse(body))
    return retarget.length > 0
      ? this.updateCartWithActions(cartId, retarget, true)
      : this.processCartResponse(body, language, true)
  }

  /** The variant to add, the first offered when none is given; one outside the store's assortment is not sold. */
  private async offeredVariantId(
    language: string,
    productId: string,
    variantId: number | undefined,
    readProduct = () => this.publishedProduct(productId)
  ): Promise<number | undefined> {
    const assortment = await this.stores.assortment(language)
    if (assortment.kind === 'all') {
      return variantId
    }
    const refused = new BadRequestException(
      `Product ${productId}${variantId ? ` variant ${variantId}` : ''} is not in the assortment of commercetools Store "${assortment.storeKey}"`
    )
    if (assortment.kind === 'none') {
      throw new LineItemNotSoldError({ cause: refused })
    }
    const client = this.serverClientService.getClient()
    const [offered, product] = await Promise.all([
      offeredVariants(client, assortment, productId),
      readProduct(),
    ])
    const variant = [product?.masterVariant, ...(product?.variants ?? [])]
      .filter((v) => v && offered?.(v.sku))
      .find((v) => variantId === undefined || v?.id === variantId)
    if (!variant) {
      throw new LineItemNotSoldError({ cause: refused })
    }
    return variant.id
  }

  async updateCartItem(
    cartId: string,
    lineItemId: string,
    quantity: number,
    { expectedVersion }: CartWriteOptions = {}
  ): Promise<CartResponse> {
    const change: CartUpdateAction = {
      action: 'changeLineItemQuantity',
      lineItemId,
      quantity,
    }
    const { shippingMode, version } = await this.getRawCart(cartId)
    if (shippingMode !== 'Multiple') {
      return this.updateCartWithAction(cartId, change, true, expectedVersion, {
        version,
      })
    }
    // The line's targets follow its new quantity in the same update: fitted before a lowering, after a raise
    return this.updateLines(
      cartId,
      (cart) => {
        const line = cart.lineItems?.find(({ id }) => id === lineItemId)
        const retarget = retargetLines({
          ...cart,
          lineItems: cart.lineItems?.map((item) =>
            item.id === lineItemId ? { ...item, quantity } : item
          ),
        })
        const lowered = (line?.quantity ?? 0) > quantity
        return lowered ? [...retarget, change] : [change, ...retarget]
      },
      expectedVersion
    )
  }

  /**
   * A line write built from the cart read just before, sent at that version; built afresh once when it moved on. With
   * the caller's `expectedVersion`, a cart past it is refused (CartVersionConflictError) instead.
   */
  private async updateLines(
    cartId: string,
    build: (cart: CartApiResponse) => CartUpdateAction[],
    expectedVersion?: number
  ): Promise<CartResponse> {
    const language = await this.getCurrentLanguage()
    const send = async (pinned?: number) => {
      const cart = await this.getRawCart(cartId)
      if (pinned !== undefined && cart.version !== pinned) {
        throw new CartVersionConflictError()
      }
      return this.updateCartWithActionsRaw(cartId, build(cart), cart.version)
    }
    const body = await send(expectedVersion).catch((error: unknown) => {
      if (!isConcurrentModificationError(error)) {
        throw error
      }
      if (expectedVersion !== undefined) {
        throw new CartVersionConflictError()
      }
      return send()
    })
    return this.processCartResponse(body, language, true)
  }

  async removeCartItem(
    cartId: string,
    lineItemId: string,
    { expectedVersion, knownVersion }: CartWriteOptions = {}
  ): Promise<CartResponse> {
    const actionData: CartUpdateAction = {
      action: 'removeLineItem',
      lineItemId,
    }

    return this.updateCartWithAction(
      cartId,
      actionData,
      true,
      expectedVersion,
      remembered(knownVersion)
    )
  }

  async setBillingAddress(
    cartId: string,
    address: SetBillingAddressRequest,
    { knownVersion }: CartWriteOptions = {}
  ): Promise<CartResponse> {
    const actionData: CartUpdateAction = {
      action: 'setBillingAddress',
      address,
    }

    return this.updateCartWithAction(
      cartId,
      actionData,
      false,
      undefined,
      remembered(knownVersion)
    )
  }

  async setShippingAddress(
    cartId: string,
    address: SetShippingAddressRequest
  ): Promise<CartResponse> {
    const { shippingMode, version } = await this.getRawCart(cartId)
    if (shippingMode === 'Multiple') {
      // One address again: its method stays unless the new address's zone has no rate for it; a split ends here
      const build =
        (keepMethod: boolean) =>
        (cart: CartApiResponse): ShopCartUpdateAction[] => {
          const single = singleEntry(cart)
          if (
            single?.shippingMethodId &&
            sameAddress(single.address, address)
          ) {
            return []
          }
          const shippingMethodId = keepMethod
            ? single?.shippingMethodId
            : undefined
          return rebuildShipping(cart, [
            {
              key: SINGLE_SHIPPING_KEY,
              address,
              shippingMethodId,
              lines: shippingMethodId ? allLines(cart) : [],
            },
          ])
        }
      return this.updateShipping(cartId, build(true)).catch(
        (error: unknown) => {
          if (this.isShippingMethodZoneError(error)) {
            return this.updateShipping(cartId, build(false))
          }
          throw error
        }
      )
    }
    const actionData: CartUpdateAction = {
      action: 'setShippingAddress',
      address,
    }

    try {
      // Try to set the shipping address first
      return await this.updateCartWithAction(
        cartId,
        actionData,
        false,
        undefined,
        { version }
      )
    } catch (error) {
      // Check if error is about shipping method not having a rate for the zone
      if (this.isShippingMethodZoneError(error)) {
        const actions: CartUpdateAction[] = [
          {
            action: 'setShippingMethod',
          },
          {
            action: 'setShippingAddress',
            address,
          },
        ]

        return this.updateCartWithActions(
          cartId,
          actions,
          false,
          undefined,
          remembered(version)
        )
      }

      // Re-throw if it's not a shipping method zone error or if no shipping method exists
      throw error
    }
  }

  /** The kept method cannot serve the new address: no rate for its zone, or no zone for its country at all. */
  private isShippingMethodZoneError(error: unknown): boolean {
    const errorMessage =
      (error as { message?: string; body?: { message?: string } }).message ||
      (error as { body?: { message?: string } }).body?.message ||
      ''
    return (
      errorMessage.includes('does not contain a shipping rate for zone') ||
      /Zone for country '[^']*' not found/.test(errorMessage)
    )
  }

  async getShippingMethods(
    cartId: string,
    splitKey?: string
  ): Promise<ShippingMethodsResponse> {
    const currentLanguage = await this.getCurrentLanguage()
    const currency = resolveCurrencyFromLanguage(currentLanguage)
    const client = await this.getClient()
    const cart = await this.getRawCart(cartId)
    if (cart.shippingMode === 'Multiple' || splitKey !== undefined) {
      // A `Multiple` cart has no address of its own: the methods for the address asked for
      const entry =
        splitKey === undefined
          ? singleEntry(cart)
          : currentEntries(cart).find(({ key }) => key === splitKey)
      if (splitKey !== undefined && !entry) {
        throw new NotFoundException(
          `No address ${splitKey} in the cart's split`
        )
      }
      return mapShippingMethodsToResponse(
        entry ? await this.methodsFor(cartId, entry) : [],
        currentLanguage,
        currency
      )
    }

    // Query shipping methods matching the cart
    const response = await client
      .shippingMethods()
      .matchingCart()
      .get({
        queryArgs: {
          cartId,
        },
      })
      .execute()

    return mapShippingMethodsToResponse(
      response.body.results || [],
      currentLanguage,
      currency
    )
  }

  async setShippingMethod(
    cartId: string,
    request: SetShippingMethodRequest
  ): Promise<CartResponse> {
    const { shippingMode, version } = await this.getRawCart(cartId)
    if (shippingMode === 'Multiple') {
      // On a split, its first address becomes the one address, as removeShippingSplit does
      return this.updateShipping(cartId, (cart) => {
        const single = singleEntry(cart) ?? currentEntries(cart)[0]
        if (!single) {
          throw new BadRequestException('The cart has no shipping address')
        }
        return rebuildShipping(cart, [
          {
            key: SINGLE_SHIPPING_KEY,
            address: single.address,
            shippingMethodId: request.shippingMethodId || undefined,
            lines: allLines(cart),
          },
        ])
      })
    }
    const actionData: CartUpdateAction = {
      action: 'setShippingMethod',
      shippingMethod: {
        typeId: 'shipping-method',
        id: request.shippingMethodId,
      },
    }

    return this.updateCartWithAction(cartId, actionData, false, undefined, {
      version,
    })
  }

  /** Each address starts with its default delivery method: commercetools sends no quantity to one without. */
  async setShippingSplit(
    cartId: string,
    shipping: SplitShippingRequest[]
  ): Promise<CartResponse> {
    const read = await this.getRawCart(cartId)
    if (read.shippingMode !== 'Multiple') {
      throw new ShippingSplitError('notSplittable')
    }
    if (isOverAssigned(read, shipping)) {
      throw new ShippingSplitError('overAssigned')
    }
    const entries = await mapCapped(
      shipping,
      MAX_PARALLEL_CALLS,
      async (entry): Promise<ShippingEntry> => {
        const methods = await this.methodsFor(cartId, entry)
        const method = methods.find((m) => m.isDefault) ?? methods[0]
        if (!method) {
          throw new ShippingSplitError('noShippingMethod')
        }
        return { ...entry, shippingMethodId: method.id }
      }
    )
    return this.updateShipping(cartId, (cart) => rebuildShipping(cart, entries))
  }

  async setSplitShippingMethod(
    cartId: string,
    key: string,
    shippingMethodId: string
  ): Promise<CartResponse> {
    return this.updateShipping(cartId, (cart) => {
      const entries = currentEntries(cart)
      if (key === SINGLE_SHIPPING_KEY || !entries.some((e) => e.key === key)) {
        throw new NotFoundException(`No address ${key} in the cart's split`)
      }
      return rebuildShipping(
        cart,
        entries.map((entry) =>
          entry.key === key ? { ...entry, shippingMethodId } : entry
        )
      )
    })
  }

  /** The split's first address becomes the cart's one address, its method chosen again. */
  async removeShippingSplit(cartId: string): Promise<CartResponse> {
    return this.updateShipping(cartId, (cart) => {
      const split = currentEntries(cart).filter(
        ({ key }) => key !== SINGLE_SHIPPING_KEY
      )
      const [first] = split
      return first
        ? rebuildShipping(cart, [
            { key: SINGLE_SHIPPING_KEY, address: first.address, lines: [] },
          ])
        : []
    })
  }

  /** The methods that can deliver to the entry's address, for this cart. */
  private async methodsFor(
    cartId: string,
    { address }: Pick<ShippingEntry, 'address'>
  ) {
    const client = await this.getClient()
    const response = await client
      .shippingMethods()
      .matchingCartLocation()
      .get({
        queryArgs: { cartId, country: address.country },
      })
      .execute()
    return response.body.results ?? []
  }

  /**
   * A shipping write on a `Multiple` cart, built from the cart as read through the shopper's own API (so only their
   * cart is written). Sent with the shop's client when it adds or removes a shipping method, which the My Carts API
   * does not take (needs manage_orders); one more try, built afresh, when the cart changed meanwhile.
   */
  private async updateShipping(
    cartId: string,
    build: (cart: CartApiResponse) => ShopCartUpdateAction[]
  ): Promise<CartResponse> {
    const language = await this.getCurrentLanguage()
    const send = async (): Promise<unknown> => {
      const cart = await this.getRawCart(cartId, CartService.CART_EXPAND)
      const actions = build(cart)
      if (actions.length === 0) {
        return cart
      }
      if (actions.every((a) => CartUpdateActionSchema.safeParse(a).success)) {
        return this.updateCartWithActionsRaw(cartId, actions, cart.version)
      }
      const response = await this.inStore(this.serverClientService.getClient())
        .carts()
        .withId({ ID: cartId })
        .post({
          body: {
            version: cart.version,
            actions: actions.map((a) => ShopCartUpdateActionSchema.parse(a)),
          },
          queryArgs: { expand: CartService.CART_EXPAND },
        })
        .execute()
      return response.body
    }
    const body = await send().catch((error: unknown) => {
      if (isConcurrentModificationError(error)) {
        return send()
      }
      throw error
    })
    return this.processCartResponse(body, language, true)
  }

  /** A code CT accepts but does not apply is rolled back, so the cart never holds a dud. */
  async addDiscountCode(
    cartId: string,
    code: string,
    {
      replaceDiscountCodeIds = [],
      expectedVersion,
    }: AddDiscountCodeOptions = {}
  ): Promise<CartResponse> {
    const actions: CartUpdateAction[] = [
      ...replaceDiscountCodeIds.map(removeDiscountCodeAction),
      { action: 'addDiscountCode', code },
    ]

    let responseBody: unknown
    try {
      responseBody = await this.updateCartWithActionsRaw(
        cartId,
        actions,
        expectedVersion
      )
    } catch (error) {
      if (isConcurrentModificationError(error)) {
        throw new CartVersionConflictError()
      }
      throw toDiscountCodeError(error)
    }

    // The POST already expands discountCodes, so the state is in hand — no re-fetch needed.
    const rawCart = CartApiResponseSchema.parse(responseBody)
    const rejection = findRejectedDiscountCode(rawCart, code)
    if (rejection) {
      // Its answer is dropped, so no stock is read for it
      await this.updateCartWithActionsRaw(
        cartId,
        [removeDiscountCodeAction(rejection.id)],
        undefined,
        rawCart
      ).catch((error) => {
        // The code stays on the cart; it maps as not applied, so it can still be removed.
        Logger.warn(
          `Failed to roll back discount code ${rejection.id} on cart ${cartId}`,
          error,
          CartService.name
        )
      })
      throw new DiscountCodeError(rejection.reason)
    }

    // With stock, as after a quantity change: the answer replaces the cart the shopper sees
    return this.mapCart(rawCart, await this.getCurrentLanguage(), true)
  }

  async removeDiscountCode(
    cartId: string,
    discountCodeId: string,
    { knownVersion }: CartWriteOptions = {}
  ): Promise<CartResponse> {
    return this.updateCartWithAction(
      cartId,
      removeDiscountCodeAction(discountCodeId),
      true,
      undefined,
      remembered(knownVersion)
    )
  }

  /** The first field on a cart without a custom Type sets the cart Type; null removes a field. */
  async setCartFields(
    cartId: string,
    fields: SetCartFieldsRequest['fields']
  ): Promise<CartResponse> {
    const cart = await this.getRawCart(cartId)
    const language = await this.getCurrentLanguage()
    // Nothing to remove from a cart without a Type: setting the Type for no field would only add it
    if (!cart.custom?.type && Object.values(fields).every((v) => v === null)) {
      return this.getCart(cartId)
    }
    // Setting the cart Type over another would wipe that Type's fields (e.g. an extension's). The Type is compared
    // by id: shopper tokens cannot expand it.
    const typeId = cart.custom?.type?.id
    if (typeId && typeId !== (await this.getCartTypeId())) {
      Logger.warn(
        `Cart ${cartId} carries the custom Type ${typeId}, not "${CART_TYPE_KEY}": its cart fields cannot be set`,
        CartService.name
      )
      throw new CartFieldsError('otherType')
    }
    const actions: CartUpdateAction[] = cart.custom?.type
      ? Object.entries(fields).map(([name, value]) => ({
          action: 'setCustomField',
          name,
          ...(value !== null && { value }),
        }))
      : [
          {
            action: 'setCustomType',
            type: { typeId: 'type', key: CART_TYPE_KEY },
            fields: Object.fromEntries(
              Object.entries(fields).filter(
                (entry): entry is [string, CartFields[string]] =>
                  entry[1] !== null
              )
            ),
          },
        ]
    const updated = await this.updateCartWithActionsRaw(
      cartId,
      actions,
      cart.version
    ).catch((error: unknown) => {
      // A value of another type than the field's (e.g. a number for a String field)
      const { statusCode, body } = error as {
        statusCode?: unknown
        body?: { errors?: { code?: unknown }[] }
      }
      throw statusCode === 400 &&
        body?.errors?.some((e) => e.code === 'InvalidField')
        ? new CartFieldsError('invalidValue')
        : error
    })
    return this.processCartResponse(updated, language, true)
  }

  /** Needs `view_types` on the API client (the scope check asks for it once fields are declared). */
  private async getCartTypeId(): Promise<string> {
    const response = await this.serverClientService
      .getClient()
      .types()
      .withKey({ key: CART_TYPE_KEY })
      .get()
      .execute()
    return response.body.id
  }

  /**
   * Get the customer's active cart in the language's Store
   * @returns The active cart, or null if no active cart exists
   */
  async getActiveCart(): Promise<CartResponse | null> {
    const currentLanguage = await this.getCurrentLanguage()
    const currency = resolveCurrencyFromLanguage(currentLanguage)
    const carts = await this.myCarts()

    try {
      const response = await carts
        .get({
          queryArgs: {
            limit: 1,
            sort: 'lastModifiedAt desc',
            where: `cartState="Active" and totalPrice(currencyCode="${currency}")`,
            expand: CartService.CART_EXPAND,
          },
        })
        .execute()

      if (response.body.results && response.body.results.length > 0) {
        return this.processCartResponse(
          response.body.results[0],
          currentLanguage
        )
      }

      return null
    } catch {
      return null
    }
  }
}
