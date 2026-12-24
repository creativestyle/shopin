import {
  BadRequestException,
  Injectable,
  Inject,
  NotFoundException,
} from '@nestjs/common'
import { PinoLogger } from 'nestjs-pino'
import { LANGUAGE_TOKEN, getLocalizedString } from '@core/i18n'
import { resolveCurrencyFromLanguage } from '@core/i18n/currency-utils'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import {
  CartResponseSchema,
  CartVersionConflictError,
  DiscountCodeError,
  InsufficientStockError,
  LineItemNotSoldError,
  ShippingSplitError,
} from '@core/contracts/cart/cart'
import { isOverAssigned } from '@core/contracts/cart/shipping-split'
import type {
  AppliedDiscountResponse,
  CartResponse,
  DiscountCodeResponse,
  SetCartFieldsRequest,
  SetBillingAddressRequest,
  SetShippingAddressRequest,
  SplitShippingRequest,
} from '@core/contracts/cart/cart'
import type {
  ShippingMethodsResponse,
  SetShippingMethodRequest,
} from '@core/contracts/cart/shipping-method'
import {
  ShippingMethodsResponseSchema,
  SetShippingMethodRequestSchema,
} from '@core/contracts/cart/shipping-method'
import type {
  AddDiscountCodeOptions,
  CartLineInput,
  CartWriteOptions,
  GetCartOptions,
} from '@core/contracts/core/data-source-interfaces'
import { randomUUID } from 'crypto'
import {
  recalculateCartTotals,
  findLineItem,
  computeGrandTotal,
  fitShippingSplit,
  shippingInCents,
} from '../helpers/cart-helpers'
import { isNoProduct } from '../helpers/no-product'
import {
  createShopinPrice,
  createShopinLineItem,
} from '../generators/shopin-cart'
import { isMockVariantId } from '../generators/shopin-product-variants'
import { createShopinProductCardForSlug } from '../generators/shopin-product-cards'
import {
  STORE_PRODUCT_DATA,
  storePriceInCents,
} from '../generators/shopin-store-product-data'
import { isProductIdInMockAssortment } from '../helpers/product-in-assortment'
import {
  getMockStock,
  stockProductSlug,
  withLineStock,
} from '../helpers/product-stock'
import { MOCK_API, type MockApi } from '../client/client.module'
import {
  MockSessionService,
  customerOwner,
  getOwnerCustomer,
  guestOwner,
  onSignIn,
  onSignUp,
} from '@integrations/mock-core'
import { mergeGuestCart } from '@core/integration-kit'

// Mirrors the commercetools `deliveryTime` custom field; pickup methods have none
const MOCK_DELIVERY_TIMES: Record<string, Record<string, string>> = {
  standard: { 'de-DE': '2-3 Werktage', 'en-US': '2-3 business days' },
  express: { 'de-DE': '1 Werktag', 'en-US': '1 business day' },
}

// Simple in-memory store for mock carts
// Cart IDs are stored in cookies, so we just need to persist cart data by ID
export const cartStore = new Map<string, CartResponse>()

/** Every write is a new version and re-evaluates the codes, as on commercetools. Stock is read, never stored. */
export function saveCart(cart: CartResponse) {
  const priced = withDiscountCodes(cart, cart.discountCodes ?? [])
  cartStore.set(cart.id, {
    ...priced,
    lineItems: priced.lineItems.map((line) => {
      const stored = { ...line }
      delete stored.maxQuantity
      return stored
    }),
    version: (cart.version ?? 0) + 1,
  })
}
// Cart id -> owner: the customer once known, the guest session before
export const cartOwnerStore = new Map<string, string>()
// Cart id -> its store, named by the language: each language has a store of its own here
const cartStoreNames = new Map<string, string>()

/**
 * Fixture codes covering each outcome. Anything unlisted is treated as invalid. As on commercetools, a code matches
 * only exactly as written: the cart takes "`code` of a DiscountCode", a "User-defined unique identifier", with no case
 * folding described (api-specs/api/types/cart/updates/CartAddDiscountCodeAction.raml and
 * api-specs/api/types/discount-code/DiscountCodeDraft.raml in github.com/commercetools/commercetools-api-reference).
 */
export const MOCK_DISCOUNT_CODES: Record<
  string,
  | {
      // The discount's name, the same in every language, as the mock's product names
      name: string
      discountInCents: number
      // What it comes off, as a commercetools cart discount's target: lineItems, shipping or totalPrice
      target?: 'items' | 'shipping' | 'total'
      minSubtotalInCents?: number
      // Limited to members of this customer group
      customerGroupId?: string
    }
  | { reason: NonNullable<DiscountCodeResponse['reason']> }
> = {
  SAVE10: { name: 'Summer sale', discountInCents: 1000 },
  SAVE5: { name: 'Newsletter thank-you', discountInCents: 500 },
  // Applies while the items sum to 100.00 or more; fewer items make it stop applying
  OVER100: {
    name: 'Large basket bonus',
    discountInCents: 1000,
    minSubtotalInCents: 10000,
  },
  // For customers in this group only; leaving it makes the code stop applying at the next cart change
  MEMBERS10: {
    name: "Members' offer",
    discountInCents: 1000,
    customerGroupId: 'mock-members',
  },
  // Off the shipping price, once a delivery method is chosen
  SHIP2: { name: 'Cheaper shipping', discountInCents: 200, target: 'shipping' },
  // Off items and shipping together
  ORDER5: { name: 'Welcome offer', discountInCents: 500, target: 'total' },
  INACTIVE: { reason: 'inactive' },
  EXPIRED: { reason: 'outOfPeriod' },
  // commercetools refuses a code before its validFrom with reason "TimeRangeNonApplicable", and holds it as "NotValid"
  // (api-specs/api/types/error/DiscountCodeNonApplicableError.raml, api-specs/api/types/cart/DiscountCodeState.raml)
  NOTYET: { reason: 'outOfPeriod' },
  USEDUP: { reason: 'usedUp' },
}

/** The fixture for this code; only the fixtures' own names, so `constructor` or `__proto__` is no code. */
const mockDiscountCode = (code: string) =>
  Object.hasOwn(MOCK_DISCOUNT_CODES, code)
    ? MOCK_DISCOUNT_CODES[code]
    : undefined

/** Whether the cart's owner is in the customer group; a guest is in none. */
const isOwnerInGroup = (cartId: string, groupId: string) =>
  getOwnerCustomer(cartOwnerStore.get(cartId))?.customerGroupIds?.includes(
    groupId
  ) ?? false

/** The lines with their totals, `cents` spread by price: each share is rounded on what is left, so no cent is lost. */
function withLineTotals(cart: CartResponse, cents: number) {
  let discountLeft = cents
  let priceLeft = cart.subtotal.regularPriceInCents
  return cart.lineItems.map((line) => {
    const price = line.price.regularPriceInCents * line.quantity
    const share =
      priceLeft > 0 ? Math.round((discountLeft * price) / priceLeft) : 0
    discountLeft -= share
    priceLeft -= price
    return {
      ...line,
      total: {
        ...createShopinPrice(price, cart.currency),
        ...(share > 0 && { discountedPriceInCents: price - share }),
      },
    }
  })
}

/** The cart with these codes, each applied or not with its reason; each discount at most what it comes off. */
function withDiscountCodes(
  cart: CartResponse,
  codes: Pick<DiscountCodeResponse, 'id' | 'code'>[]
): CartResponse {
  const offered: AppliedDiscountResponse[] = []
  const evaluated = codes.map(({ id, code }): DiscountCodeResponse => {
    const fixture = mockDiscountCode(code)
    if (fixture && 'reason' in fixture) {
      return { id, code, applied: false, reason: fixture.reason }
    }
    const minSubtotal = fixture?.minSubtotalInCents ?? 0
    const groupId = fixture?.customerGroupId
    if (
      !fixture ||
      cart.subtotal.regularPriceInCents < minSubtotal ||
      (groupId && !isOwnerInGroup(cart.id, groupId))
    ) {
      return { id, code, applied: false, reason: 'notApplicable' }
    }
    offered.push({
      id: `mock-cart-discount-${code}`,
      name: fixture.name,
      target: fixture.target ?? 'items',
      amount: createShopinPrice(fixture.discountInCents, cart.currency),
    })
    return { id, code, applied: true }
  })
  // As on commercetools, where "negative values are rounded to zero" (https://docs.commercetools.com/api/projects/cartDiscounts)
  const subtotal = cart.subtotal.regularPriceInCents
  const shippingPrice = cart.shippingInfo?.price.regularPriceInCents ?? 0
  // A split's shipping has no single price to reduce, but the total still covers it
  const left = {
    items: subtotal,
    shipping: shippingPrice,
    total: subtotal + shippingInCents(cart),
  }
  const taken = { items: 0, shipping: 0, total: 0 }
  const discounts: AppliedDiscountResponse[] = []
  // The total last: it takes from what the others left
  for (const target of ['items', 'shipping', 'total'] as const) {
    for (const discount of offered.filter((d) => d.target === target)) {
      const cents = Math.min(discount.amount.regularPriceInCents, left[target])
      if (cents > 0) {
        taken[target] += cents
        left.total -= cents
        if (target !== 'total') {
          left[target] -= cents
        }
        const amount = createShopinPrice(cents, cart.currency)
        discounts.push({ ...discount, amount })
      }
    }
  }
  const priced = (cents: number) =>
    cents > 0 ? createShopinPrice(cents, cart.currency) : undefined
  const discountAmount = priced(taken.items + taken.shipping + taken.total)
  const shippingInfo = cart.shippingInfo && {
    ...cart.shippingInfo,
    price: {
      ...cart.shippingInfo.price,
      discountedPriceInCents:
        taken.shipping > 0 ? shippingPrice - taken.shipping : undefined,
    },
  }
  return {
    ...cart,
    lineItems: withLineTotals(cart, taken.items),
    discountCodes: evaluated.length > 0 ? evaluated : undefined,
    discounts: discounts.length > 0 ? discounts : undefined,
    discountAmount,
    discountOnTotal: priced(taken.total),
    shippingInfo,
    grandTotal: computeGrandTotal({ ...cart, discountAmount }),
  }
}

const ownCartIds = (owner: string) =>
  [...cartOwnerStore]
    .filter(
      ([cartId, cartOwner]) => cartStore.has(cartId) && cartOwner === owner
    )
    .map(([cartId]) => cartId)

function mergeLineItems(target: CartResponse, source: CartResponse) {
  const { add, raise } = mergeGuestCart(target.lineItems, source.lineItems)
  let merged: CartResponse = {
    ...target,
    lineItems: target.lineItems.map((item) => {
      const quantity = raise.find(({ line }) => line === item)?.quantity
      return quantity ? { ...item, quantity } : item
    }),
  }
  const changes = [
    ...raise.map(({ line, quantity }) => ({
      line,
      more: quantity - line.quantity,
    })),
    ...add.map((line) => ({ line, more: line.quantity })),
  ]
  for (const { line, more } of changes) {
    merged = {
      ...merged,
      ...recalculateCartTotals(
        merged,
        line.price.regularPriceInCents * more,
        more
      ),
    }
  }
  return { ...merged, lineItems: [...merged.lineItems, ...add] }
}

/** The guest's carts join the customer's by the project's rule (`mergeGuestCart`), store by store; one of a store they have no cart in becomes theirs. */
export function moveGuestCartsToCustomer(
  guestSessionId: string,
  customerId: string
) {
  const owner = customerOwner(customerId)
  for (const guestCartId of ownCartIds(guestOwner(guestSessionId))) {
    const guestCart = cartStore.get(guestCartId)!
    const customerCartId = ownCartIds(owner)
      .filter(
        (id) => cartStoreNames.get(id) === cartStoreNames.get(guestCartId)
      )
      .at(-1)
    if (!customerCartId) {
      cartOwnerStore.set(guestCartId, owner)
      continue
    }
    saveCart(mergeLineItems(cartStore.get(customerCartId)!, guestCart))
    cartStore.delete(guestCartId)
    cartOwnerStore.delete(guestCartId)
  }
}

onSignIn(moveGuestCartsToCustomer)

/** At sign-up the account gets a copy of each guest cart with lines, in a cart of its own; the guest keeps theirs. */
export function copyGuestCartsToCustomer(
  guestSessionId: string,
  customerId: string
) {
  for (const guestCartId of ownCartIds(guestOwner(guestSessionId))) {
    const guestCart = cartStore.get(guestCartId)!
    // as on commercetools: an empty cart is not copied
    if (guestCart.lineItems.length === 0) {
      continue
    }
    const cartId = `mock-cart-${randomUUID()}`
    const empty: CartResponse = {
      id: cartId,
      version: 0,
      lineItems: [],
      subtotal: createShopinPrice(0, guestCart.currency),
      grandTotal: createShopinPrice(0, guestCart.currency),
      currency: guestCart.currency,
      itemCount: 0,
      splittable: true,
    }
    saveCart(
      mergeLineItems(empty, {
        ...guestCart,
        lineItems: guestCart.lineItems.map((line) => ({
          ...line,
          id: `line-item-${randomUUID()}`,
        })),
      })
    )
    cartOwnerStore.set(cartId, customerOwner(customerId))
    cartStoreNames.set(cartId, cartStoreNames.get(guestCartId)!)
  }
}

onSignUp(copyGuestCartsToCustomer)

/** The cart on one address again: no split, and the total without its shipping. */
function withoutSplit(cart: CartResponse): CartResponse {
  if (!cart.shippingSplit) {
    return cart
  }
  const single = { ...cart, shippingSplit: undefined }
  return { ...single, grandTotal: computeGrandTotal(single) }
}

function splitEntry(cart: CartResponse, key: string) {
  const entry = cart.shippingSplit?.find((s) => s.key === key)
  if (!entry) {
    throw new NotFoundException(`No address ${key} in the cart's split`)
  }
  return entry
}

@Injectable()
export class CartService {
  constructor(
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    private readonly logger: PinoLogger,
    private readonly sessionService: MockSessionService,
    @Inject(MOCK_API) private readonly mockApi: MockApi
  ) {
    this.logger.setContext(CartService.name)
  }

  /** Refuses a product or variant the language's store does not sell as not sold. */
  private checkAssortment(productId: string, variantId?: string) {
    const language = this.languageProvider.getCurrentLanguage()
    const getFaker = () => this.mockApi.getFaker()
    if (
      !isProductIdInMockAssortment(getFaker, language, productId, variantId)
    ) {
      throw new LineItemNotSoldError({
        cause: new BadRequestException(
          `Product ${productId} is not in the store's assortment`
        ),
      })
    }
  }

  /** The store's own price of the product, else the mock's flat line price. */
  private linePriceInCents(productId: string): number {
    const language = this.languageProvider.getCurrentLanguage()
    const slug = STORE_PRODUCT_DATA.storePricedProduct
    const faker = this.mockApi.getFaker()
    const storePriced =
      createShopinProductCardForSlug(faker, slug).id === productId
    return (storePriced ? storePriceInCents(language, slug) : undefined) ?? 1000
  }

  // A fixture field, like the discount codes
  readonly writableCartFields = ['giftMessage']

  /** With inventory (the default, as on commercetools), lines of a stock fixture carry their stock as `maxQuantity`. */
  async getCart(
    cartId: string,
    { withInventory = true }: GetCartOptions = {}
  ): Promise<CartResponse> {
    const cart = cartStore.get(cartId)
    // A cart of another store is not found, as on commercetools
    if (!cart || !this.isOfThisStore(cartId)) {
      this.logger.warn({ cartId }, 'Cart not found')
      throw new NotFoundException(`Cart not found: ${cartId}`)
    }
    return CartResponseSchema.parse(
      withInventory ? withLineStock(() => this.mockApi.getFaker(), cart) : cart
    )
  }

  private isOfThisStore(cartId: string): boolean {
    return (
      cartStoreNames.get(cartId) === this.languageProvider.getCurrentLanguage()
    )
  }

  /** The cart, refused when it is no longer at the version the caller checked. */
  private async getCartAt(cartId: string, expectedVersion?: number) {
    const cart = await this.getCart(cartId)
    if (expectedVersion !== undefined && expectedVersion !== cart.version) {
      throw new CartVersionConflictError()
    }
    return cart
  }

  private async save(cart: CartResponse): Promise<CartResponse> {
    saveCart(cart)
    return this.getCart(cart.id)
  }

  async setCartFields(
    cartId: string,
    fields: SetCartFieldsRequest['fields']
  ): Promise<CartResponse> {
    const cart = await this.getCart(cartId)
    const next = { ...cart.fields }
    for (const [name, value] of Object.entries(fields)) {
      if (value === null) {
        delete next[name]
      } else {
        next[name] = value
      }
    }
    return this.save({
      ...cart,
      fields: Object.keys(next).length > 0 ? next : undefined,
    })
  }

  async createCart(): Promise<CartResponse> {
    const currentLanguage = this.languageProvider.getCurrentLanguage()
    const resolvedCurrency = resolveCurrencyFromLanguage(currentLanguage)
    const cartId = `mock-cart-${randomUUID()}`
    const cart: CartResponse = {
      id: cartId,
      version: 1,
      lineItems: [],
      subtotal: createShopinPrice(0, resolvedCurrency),
      grandTotal: createShopinPrice(0, resolvedCurrency),
      currency: resolvedCurrency,
      itemCount: 0,
      splittable: true,
    }
    cartStore.set(cartId, cart)
    cartStoreNames.set(cartId, currentLanguage)
    const owner = await this.sessionService.getOwner()
    if (owner) {
      cartOwnerStore.set(cartId, owner)
    }
    return CartResponseSchema.parse(cart)
  }

  async addToCart(
    cartId: string,
    productId: string,
    variantId?: string,
    quantity?: number,
    { expectedVersion }: CartWriteOptions = {}
  ): Promise<CartResponse> {
    const stock = getMockStock(
      () => this.mockApi.getFaker(),
      productId,
      variantId
    )
    if (stock) {
      // Lines are never merged: the variant's quantity is all its lines', a line without a variant the default one's
      const inCart = (await this.getCartAt(cartId, expectedVersion)).lineItems
        .filter((line) => line.productId === productId)
        .filter(
          (line) =>
            (line.variantId ?? stock.defaultVariantId) === stock.variantId
        )
        .reduce((sum, line) => sum + line.quantity, 0)
      if (inCart + (quantity ?? 1) > stock.availableQuantity) {
        throw new InsufficientStockError(stock.availableQuantity)
      }
    }
    return this.addLineItems(
      cartId,
      [{ productId, variantId, quantity: quantity ?? 1 }],
      { expectedVersion }
    )
  }

  /** Every line checked before the cart changes, so a refused one adds none. */
  async addLineItems(
    cartId: string,
    items: CartLineInput[],
    { expectedVersion }: CartWriteOptions = {}
  ): Promise<CartResponse> {
    const cart = await this.getCartAt(cartId, expectedVersion)
    if (items.some(({ productId }) => isNoProduct(productId))) {
      throw new LineItemNotSoldError()
    }
    items.forEach(({ productId, variantId }) => {
      this.checkAssortment(productId, variantId)
      if (variantId !== undefined && !isMockVariantId(variantId)) {
        throw new BadRequestException('unknownVariant')
      }
    })
    const updatedCart = items.reduce<CartResponse>(
      (current, { productId, variantId, quantity }) => {
        const itemPriceInCents = this.linePriceInCents(productId)
        return {
          ...current,
          lineItems: [
            ...current.lineItems,
            {
              ...createShopinLineItem(
                productId,
                variantId,
                quantity,
                current.currency,
                itemPriceInCents
              ),
              // A stock fixture's own slug: its page link, and the page an order of it expires
              productSlug:
                stockProductSlug(() => this.mockApi.getFaker(), productId) ??
                productId,
            },
          ],
          ...recalculateCartTotals(
            current,
            itemPriceInCents * quantity,
            quantity
          ),
        }
      },
      cart
    )

    return this.save(updatedCart)
  }

  async updateCartItem(
    cartId: string,
    lineItemId: string,
    quantity: number,
    { expectedVersion }: CartWriteOptions = {}
  ): Promise<CartResponse> {
    const cart = await this.getCartAt(cartId, expectedVersion)
    const { lineItem, index } = findLineItem(cart, lineItemId)

    const quantityDiff = quantity - lineItem.quantity
    const priceDiff = lineItem.price.regularPriceInCents * quantityDiff

    const updatedLineItems = [...cart.lineItems]
    updatedLineItems[index] = {
      ...lineItem,
      quantity,
    }

    const updatedCart: CartResponse = {
      ...cart,
      lineItems: updatedLineItems,
      ...recalculateCartTotals(cart, priceDiff, quantityDiff),
      shippingSplit: fitShippingSplit(cart.shippingSplit, lineItemId, quantity),
    }

    return this.save(updatedCart)
  }

  async removeCartItem(
    cartId: string,
    lineItemId: string,
    { expectedVersion }: CartWriteOptions = {}
  ): Promise<CartResponse> {
    const cart = await this.getCartAt(cartId, expectedVersion)
    const { lineItem } = findLineItem(cart, lineItemId)

    const priceDiff = -lineItem.price.regularPriceInCents * lineItem.quantity
    const quantityDiff = -lineItem.quantity

    const updatedLineItems = cart.lineItems.filter(
      (item) => item.id !== lineItemId
    )

    const updatedCart: CartResponse = {
      ...cart,
      lineItems: updatedLineItems,
      ...recalculateCartTotals(cart, priceDiff, quantityDiff),
      shippingSplit: fitShippingSplit(cart.shippingSplit, lineItemId, 0),
    }

    return this.save(updatedCart)
  }

  async addDiscountCode(
    cartId: string,
    code: string,
    {
      replaceDiscountCodeIds = [],
      expectedVersion,
    }: AddDiscountCodeOptions = {}
  ): Promise<CartResponse> {
    const cart = await this.getCartAt(cartId, expectedVersion)
    const kept = (cart.discountCodes ?? []).filter(
      (entry) => !replaceDiscountCodeIds.includes(entry.id)
    )
    if (kept.some((entry) => entry.code === code)) {
      throw new DiscountCodeError('alreadyApplied')
    }

    if (!mockDiscountCode(code)) {
      throw new DiscountCodeError('invalid')
    }
    const next = withDiscountCodes(cart, [
      ...kept,
      { id: `mock-discount-${code}`, code },
    ])
    const added = next.discountCodes?.at(-1)
    if (added?.reason) {
      throw new DiscountCodeError(added.reason)
    }

    return this.save(next)
  }

  async removeDiscountCode(
    cartId: string,
    discountCodeId: string
  ): Promise<CartResponse> {
    const cart = await this.getCart(cartId)
    return this.save({
      ...cart,
      discountCodes: cart.discountCodes?.filter(
        (entry) => entry.id !== discountCodeId
      ),
    })
  }

  async getActiveCart(): Promise<CartResponse | null> {
    const customerId = await this.sessionService.getCustomerId()
    if (!customerId) {
      return null
    }
    // Newest cart the customer owns in this store, as commercetools' activeCart
    const activeCartId = ownCartIds(customerOwner(customerId))
      .filter((cartId) => this.isOfThisStore(cartId))
      .at(-1)
    return activeCartId ? this.getCart(activeCartId) : null
  }

  async setBillingAddress(
    cartId: string,
    address: SetBillingAddressRequest
  ): Promise<CartResponse> {
    const cart = await this.getCart(cartId)
    const updatedCart: CartResponse = {
      ...cart,
      billingAddress: address,
    }
    return this.save(updatedCart)
  }

  async setShippingAddress(
    cartId: string,
    address: SetShippingAddressRequest
  ): Promise<CartResponse> {
    const cart = await this.getCart(cartId)
    return this.save(withoutSplit({ ...cart, shippingAddress: address }))
  }

  /** The same methods for every address; a key the cart's split does not have is not found. */
  async getShippingMethods(
    cartId: string,
    splitKey?: string
  ): Promise<ShippingMethodsResponse> {
    if (splitKey !== undefined) {
      const cart = await this.getCart(cartId)
      splitEntry(cart, splitKey)
    }
    const currentLanguage = this.languageProvider.getCurrentLanguage()
    const currency = resolveCurrencyFromLanguage(currentLanguage)
    const price = (regularPriceInCents: number) => ({
      regularPriceInCents,
      currency,
      fractionDigits: 2,
    })

    const mockShippingMethods = [
      {
        id: 'standard',
        localizedName: {
          'de-DE': 'DHL Standardlieferung',
          'en-US': 'DHL Standard Delivery',
        },
        price: price(0),
        isDefault: true,
      },
      {
        id: 'express',
        localizedName: {
          'de-DE': 'DHL Expresslieferung',
          'en-US': 'DHL Express Delivery',
        },
        price: price(300),
        isDefault: false,
      },
      {
        id: 'packstation',
        localizedName: {
          'de-DE': 'DHL Packstation',
          'en-US': 'DHL Packstation',
        },
        price: price(0),
        isDefault: false,
      },
      {
        id: 'store',
        localizedName: {
          'de-DE': 'Abholung im Store',
          'en-US': 'Store Pickup',
        },
        localizedDescription: {
          'de-DE': 'Kostenlos in einen SHOPIN Store',
          'en-US': 'Free to a SHOPIN Store',
        },
        price: price(0),
        isDefault: false,
      },
    ]

    return ShippingMethodsResponseSchema.parse({
      shippingMethods: mockShippingMethods.map(
        ({ localizedName, localizedDescription, ...method }) => ({
          ...method,
          name: getLocalizedString(localizedName, currentLanguage),
          description: getLocalizedString(
            localizedDescription,
            currentLanguage
          ),
          deliveryTime: getLocalizedString(
            MOCK_DELIVERY_TIMES[method.id],
            currentLanguage
          ),
        })
      ),
    })
  }

  async setShippingMethod(
    cartId: string,
    request: SetShippingMethodRequest
  ): Promise<CartResponse> {
    const validatedRequest = SetShippingMethodRequestSchema.parse(request)
    const cart = withoutSplit(await this.getCart(cartId))

    if (!validatedRequest.shippingMethodId) {
      const updatedCart: CartResponse = {
        ...cart,
        shippingInfo: undefined,
        grandTotal: computeGrandTotal({ ...cart, shippingInfo: undefined }),
      }
      return this.save(updatedCart)
    }

    const shippingInfo = await this.shippingInfo(
      cartId,
      validatedRequest.shippingMethodId
    )
    const updatedCart: CartResponse = {
      ...cart,
      shippingInfo,
      grandTotal: computeGrandTotal({ ...cart, shippingInfo }),
    }
    return this.save(updatedCart)
  }

  private async shippingInfo(
    cartId: string,
    shippingMethodId: string
  ): Promise<NonNullable<CartResponse['shippingInfo']>> {
    const { shippingMethods } = await this.getShippingMethods(cartId)
    const selectedMethod = shippingMethods.find(
      (m) => m.id === shippingMethodId
    )
    if (!selectedMethod) {
      throw new NotFoundException(
        `Shipping method not found: ${shippingMethodId}`
      )
    }
    return {
      shippingMethodId: selectedMethod.id,
      shippingMethodName: selectedMethod.name,
      deliveryTime: getLocalizedString(
        MOCK_DELIVERY_TIMES[selectedMethod.id],
        this.languageProvider.getCurrentLanguage()
      ),
      price: selectedMethod.price,
    }
  }

  async setShippingSplit(
    cartId: string,
    shipping: SplitShippingRequest[]
  ): Promise<CartResponse> {
    const cart = await this.getCart(cartId)
    if (isOverAssigned(cart, shipping)) {
      throw new ShippingSplitError('overAssigned')
    }
    const shippingSplit = shipping.map(({ key, address, lines }) => ({
      key,
      address,
      lines,
    }))
    return this.save({
      ...cart,
      // The first address stands for the cart's, as commercetools keeps one for its tax country
      shippingAddress: shipping[0]?.address,
      shippingInfo: undefined,
      shippingSplit,
      grandTotal: computeGrandTotal({
        ...cart,
        shippingInfo: undefined,
        shippingSplit,
      }),
    })
  }

  async setSplitShippingMethod(
    cartId: string,
    key: string,
    shippingMethodId: string
  ): Promise<CartResponse> {
    const cart = await this.getCart(cartId)
    splitEntry(cart, key)
    const shippingInfo = await this.shippingInfo(cartId, shippingMethodId)
    const shippingSplit = cart.shippingSplit?.map((entry) =>
      entry.key === key ? { ...entry, shippingInfo } : entry
    )
    return this.save({
      ...cart,
      shippingSplit,
      grandTotal: computeGrandTotal({ ...cart, shippingSplit }),
    })
  }

  async removeShippingSplit(cartId: string): Promise<CartResponse> {
    return this.save(withoutSplit(await this.getCart(cartId)))
  }
}
