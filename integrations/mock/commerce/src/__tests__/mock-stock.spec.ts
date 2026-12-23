import assert from 'node:assert/strict'
import { afterEach, describe, it, mock } from 'node:test'
import {
  BadRequestException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common'
import {
  InsufficientStockError,
  linesAboveStock,
} from '@core/contracts/cart/cart'
import { outOfStockLines } from '@core/contracts/order/order-out-of-stock'
import { PaidOrderService, ProductService } from '../services'
import { CartPaymentService } from '../services/cart-payment.service'
import { cartStore } from '../services/cart.service'
import {
  PARTLY_SOLD_OUT_STOCK,
  setSlugStock,
  STOCK_PRODUCTS,
} from '../generators'
import { MockStockHooksController } from '../test-hooks'
import { createCartService, enUsMockApi } from './create-cart-service'

/** The lines an order was refused for stock, read from its 422; undefined for any other refusal. */
const linesOf = (error: unknown) =>
  error instanceof UnprocessableEntityException
    ? outOfStockLines(error.getResponse())
    : undefined

const products = () =>
  new ProductService(enUsMockApi, {
    getCurrentLanguage: () => 'en-US',
  } as never)

describe('mock stock on the product page', () => {
  it('has stock left only of the partly sold-out product’s default variant', async () => {
    const { product } = await products().getProduct(
      STOCK_PRODUCTS.partlySoldOut
    )
    const [first, ...rest] = product.variants ?? []

    assert.equal(product.variantId, first?.id)
    assert.equal(first?.availableQuantity, PARTLY_SOLD_OUT_STOCK)
    assert.ok(rest.length > 0)
    assert.ok(rest.every((v) => v.availableQuantity === 0))
  })

  it('offers a size of the partly sold-out product whose every variant is sold out', async () => {
    const { product } = await products().getProduct(
      STOCK_PRODUCTS.partlySoldOut
    )
    const size = (v: NonNullable<typeof product.variants>[number]) =>
      v.attributes.find(({ name }) => name === 'size')?.value
    const inStock = new Set(
      product.variants?.filter((v) => v.availableQuantity !== 0).map(size)
    )

    assert.ok(product.variants?.some((v) => !inStock.has(size(v))))
  })

  it('has every variant of the sold-out product at 0', async () => {
    const { product } = await products().getProduct(STOCK_PRODUCTS.soldOut)

    assert.ok(product.variants?.length)
    assert.ok(product.variants.every((v) => v.availableQuantity === 0))
  })

  it('has one unit of the last-unit product’s default variant and none of any other', async () => {
    const { product } = await products().getProduct(STOCK_PRODUCTS.lastUnit)
    const [first, ...rest] = product.variants ?? []

    assert.equal(product.variantId, first?.id)
    assert.equal(first?.availableQuantity, 1)
    assert.ok(rest.every((v) => v.availableQuantity === 0))
  })

  it('tracks no stock of any other product', async () => {
    const { product } = await products().getProduct('e2e-regular-product')

    assert.ok(product.variants?.every((v) => v.availableQuantity === undefined))
  })

  it('answers the same stock in the sale status as on the page', async () => {
    const { product } = await products().getProduct(
      STOCK_PRODUCTS.partlySoldOut
    )
    const [first, second] = product.variants ?? []
    assert.ok(first && second)

    assert.deepEqual(
      await products().getSaleStatus([
        { productId: product.id, variantId: first.id },
        { productId: product.id, variantId: second.id },
        { productId: product.id },
      ]),
      [
        { sold: true, availableQuantity: PARTLY_SOLD_OUT_STOCK },
        { sold: true, availableQuantity: 0 },
        { sold: true, availableQuantity: PARTLY_SOLD_OUT_STOCK },
      ]
    )
  })
})

describe('mock cart stock', () => {
  it("names a stock fixture's line by the fixture's own slug, any other line by its product id", async () => {
    const { product } = await products().getProduct(
      STOCK_PRODUCTS.partlySoldOut
    )
    const service = createCartService()
    const { id } = await service.createCart()

    await service.addToCart(id, product.id, product.variantId, 1)
    const { lineItems } = await service.addToCart(id, 'p-1')

    assert.deepEqual(
      lineItems.map((line) => line.productSlug),
      [STOCK_PRODUCTS.partlySoldOut, 'p-1']
    )
  })

  it('adds up to the stock, counting what the cart holds, and refuses more without changing the cart', async () => {
    const { product } = await products().getProduct(
      STOCK_PRODUCTS.partlySoldOut
    )
    const service = createCartService()
    const { id } = await service.createCart()

    await service.addToCart(id, product.id, product.variantId, 1)
    const before = await service.addToCart(
      id,
      product.id,
      product.variantId,
      PARTLY_SOLD_OUT_STOCK - 1
    )

    await assert.rejects(
      service.addToCart(id, product.id, product.variantId, 1),
      (error) =>
        error instanceof InsufficientStockError &&
        error.availableQuantity === PARTLY_SOLD_OUT_STOCK
    )
    assert.deepEqual(await service.getCart(id), before)
  })

  it('counts the lines added without a variant and those added with the default variant together', async () => {
    const { product } = await products().getProduct(
      STOCK_PRODUCTS.partlySoldOut
    )
    const service = createCartService()
    const { id } = await service.createCart()

    await service.addToCart(id, product.id, undefined, 1)
    const before = await service.addToCart(
      id,
      product.id,
      product.variantId,
      PARTLY_SOLD_OUT_STOCK - 1
    )

    await assert.rejects(
      service.addToCart(id, product.id, undefined, 1),
      InsufficientStockError
    )
    await assert.rejects(
      service.addToCart(id, product.id, product.variantId, 1),
      InsufficientStockError
    )
    assert.deepEqual(await service.getCart(id), before)
  })

  it('refuses a sold-out variant with none available', async () => {
    const { product } = await products().getProduct(STOCK_PRODUCTS.soldOut)
    const service = createCartService()
    const { id } = await service.createCart()

    await assert.rejects(
      service.addToCart(id, product.id, product.variantId),
      (error) =>
        error instanceof InsufficientStockError && error.availableQuantity === 0
    )
  })

  it('adds any quantity of a product that tracks no stock', async () => {
    const service = createCartService()
    const { id } = await service.createCart()

    const cart = await service.addToCart(id, 'p-1', '1', 50)

    assert.equal(cart.lineItems[0]?.quantity, 50)
  })
})

/** The partly sold-out product's default variant: its product id and variant id. */
async function partlySoldOut() {
  const { product } = await products().getProduct(STOCK_PRODUCTS.partlySoldOut)
  return { productId: product.id, variantId: product.variantId }
}

/** Sets the partly sold-out default variant's stock; undefined restores the fixture's. */
const setStock = (variantId: string, availableQuantity?: number) =>
  setSlugStock(STOCK_PRODUCTS.partlySoldOut, variantId, availableQuantity)

describe('mock cart lines carry their stock', () => {
  afterEach(async () => setStock((await partlySoldOut()).variantId))

  it('as maxQuantity when read with inventory (the default), and only on lines that track stock', async () => {
    const { productId, variantId } = await partlySoldOut()
    const service = createCartService()
    const { id } = await service.createCart()
    await service.addToCart(id, productId, variantId, 1)
    await service.addToCart(id, 'p-1', '1', 5)

    const [tracked, untracked] = (await service.getCart(id)).lineItems

    assert.equal(tracked?.maxQuantity, PARTLY_SOLD_OUT_STOCK)
    assert.equal(untracked?.maxQuantity, undefined)
    const without = await service.getCart(id, { withInventory: false })
    assert.ok(without.lineItems.every((l) => l.maxQuantity === undefined))
  })

  it('read from the stock now, never stored with the cart', async () => {
    const { productId, variantId } = await partlySoldOut()
    const service = createCartService()
    const { id } = await service.createCart()
    await service.addToCart(id, productId, variantId, 2)
    await service.setCartFields(id, { giftMessage: 'Hi' })

    setStock(variantId, 1)

    assert.equal((await service.getCart(id)).lineItems[0]?.maxQuantity, 1)
    assert.equal(cartStore.get(id)?.lineItems[0]?.maxQuantity, undefined)
  })
})

describe('the mock stock hook', () => {
  const hook = (value?: string) =>
    new MockStockHooksController({ get: () => value } as never)

  afterEach(async () => setStock((await partlySoldOut()).variantId))

  it('sets a variant’s stock on its page, in the sale status and in the cart, and null restores the fixture’s', async () => {
    const { productId, variantId } = await partlySoldOut()
    const page = async () =>
      (await products().getProduct(STOCK_PRODUCTS.partlySoldOut)).product
        .variants?.[0]?.availableQuantity

    hook('true').setStock(STOCK_PRODUCTS.partlySoldOut, {
      variantId,
      availableQuantity: 1,
    })

    assert.equal(await page(), 1)
    assert.deepEqual(
      await products().getSaleStatus([{ productId, variantId }]),
      [{ sold: true, availableQuantity: 1 }]
    )
    const service = createCartService()
    const { id } = await service.createCart()
    await assert.rejects(
      service.addToCart(id, productId, variantId, 2),
      (error) =>
        error instanceof InsufficientStockError && error.availableQuantity === 1
    )

    hook('true').setStock(STOCK_PRODUCTS.partlySoldOut, {
      variantId,
      availableQuantity: null,
    })
    assert.equal(await page(), PARTLY_SOLD_OUT_STOCK)
  })

  it('is not found unless MOCK_COMMERCE_TEST_HOOKS is exactly true, and changes nothing', async () => {
    const { variantId } = await partlySoldOut()
    for (const value of [undefined, '', 'TRUE']) {
      assert.throws(
        () =>
          hook(value).setStock(STOCK_PRODUCTS.partlySoldOut, {
            variantId,
            availableQuantity: 0,
          }),
        NotFoundException
      )
    }
    const { product } = await products().getProduct(
      STOCK_PRODUCTS.partlySoldOut
    )
    assert.equal(
      product.variants?.[0]?.availableQuantity,
      PARTLY_SOLD_OUT_STOCK
    )
  })

  it('knows only the stock fixtures, and refuses a missing variant or a quantity that is no whole number', () => {
    assert.throws(
      () =>
        hook('true').setStock('e2e-regular-product', {
          variantId: '1',
          availableQuantity: 1,
        }),
      NotFoundException
    )
    for (const body of [
      { availableQuantity: 1 },
      { variantId: '', availableQuantity: 1 },
      { variantId: '1', availableQuantity: -1 },
      { variantId: '1', availableQuantity: 1.5 },
      { variantId: '1', availableQuantity: '1' },
      { variantId: '1' },
    ]) {
      assert.throws(
        () => hook('true').setStock(STOCK_PRODUCTS.partlySoldOut, body),
        BadRequestException
      )
    }
  })
})

describe('mock paid order and stock', () => {
  const logger = { setContext: mock.fn(), warn: mock.fn(), info: mock.fn() }

  afterEach(async () => setStock((await partlySoldOut()).variantId))

  /** A cart with these lines, a payment started on it: ordering it pays its total with that payment. */
  async function cartReadyToOrder(
    lines: { productId: string; variantId?: string; quantity: number }[]
  ) {
    const service = createCartService()
    const { id } = await service.createCart()
    for (const { productId, variantId, quantity } of lines) {
      await service.addToCart(id, productId, variantId, quantity)
    }
    const payment = new CartPaymentService(service)
    await payment.setPaymentMethod(id, {
      paymentMethodId: 'invoice',
      provider: 'mock',
      paymentMethodName: 'Invoice',
    })
    const amount = (await service.getCart(id)).grandTotal
    await payment.startPayment(id, {
      id: `pay-${id}`,
      amount,
      after: undefined,
    })
    const paidOrder = new PaidOrderService(logger as never, enUsMockApi)
    return {
      cartId: id,
      lineIds: (await service.getCart(id)).lineItems.map((l) => l.id),
      paidOrder,
      cart: () => service.getCart(id),
      order: () =>
        paidOrder.createOrder(id, { id: `pay-${id}`, amount, status: 'paid' }),
    }
  }

  it('refuses for good a line above the stock now, naming it with that stock, and orders nothing', async () => {
    const { productId, variantId } = await partlySoldOut()
    const { cartId, lineIds, paidOrder, order } = await cartReadyToOrder([
      { productId, variantId, quantity: 2 },
      { productId: 'p-1', quantity: 5 },
    ])
    setStock(variantId, 1)

    const error = await order().catch((caught: unknown) => caught)

    assert.ok(error instanceof UnprocessableEntityException)
    assert.deepEqual(linesOf(error), [
      { lineItemId: lineIds[0], availableQuantity: 1 },
    ])
    assert.equal(await paidOrder.findOrder(cartId), null)
    assert.ok(cartStore.has(cartId))
  })

  it('counts every line of the variant, and names each of them', async () => {
    const { productId, variantId } = await partlySoldOut()
    const { lineIds, order } = await cartReadyToOrder([
      { productId, quantity: 1 },
      { productId, variantId, quantity: 1 },
    ])
    setStock(variantId, 1)

    const error = await order().catch((caught: unknown) => caught)

    assert.deepEqual(
      linesOf(error)?.map((line) => line.lineItemId),
      lineIds
    )
  })

  it('names the same lines before payment (linesAboveStock) as the order refusal, a line without a variant counted as the default one', async () => {
    const { productId, variantId } = await partlySoldOut()
    const { lineIds, cart, order } = await cartReadyToOrder([
      { productId, quantity: 1 },
      { productId, variantId, quantity: 1 },
    ])
    setStock(variantId, 1)

    const beforePayment = linesAboveStock((await cart()).lineItems)
    const error = await order().catch((caught: unknown) => caught)

    assert.deepEqual([...beforePayment.keys()], lineIds)
    assert.deepEqual(linesOf(error), [
      { lineItemId: lineIds[0], availableQuantity: 1 },
      { lineItemId: lineIds[1], availableQuantity: 1 },
    ])
  })

  it('takes an order off the stock, every line of the variant, so the next cart finds it sold out', async () => {
    const { productId, variantId } = await partlySoldOut()
    const { order } = await cartReadyToOrder([
      { productId, quantity: 1 },
      { productId, variantId, quantity: PARTLY_SOLD_OUT_STOCK - 1 },
    ])

    assert.ok(await order())
    const { product } = await products().getProduct(
      STOCK_PRODUCTS.partlySoldOut
    )
    assert.equal(product.variants?.[0]?.availableQuantity, 0)
    const service = createCartService()
    const { id } = await service.createCart()
    await assert.rejects(
      service.addToCart(id, productId, variantId, 1),
      (error) =>
        error instanceof InsufficientStockError && error.availableQuantity === 0
    )
  })

  it('leaves the stock as it was when it refuses the order', async () => {
    const { productId, variantId } = await partlySoldOut()
    const { order } = await cartReadyToOrder([
      { productId, variantId, quantity: PARTLY_SOLD_OUT_STOCK },
    ])
    setStock(variantId, 1)

    await order().catch(() => undefined)

    assert.equal(
      (await products().getProduct(STOCK_PRODUCTS.partlySoldOut)).product
        .variants?.[0]?.availableQuantity,
      1
    )
  })

  it('restores the fixture’s stock once the hook clears it', async () => {
    const { productId, variantId } = await partlySoldOut()
    const { order } = await cartReadyToOrder([
      { productId, variantId, quantity: 1 },
    ])
    assert.ok(await order())

    setStock(variantId)

    assert.equal(
      (await products().getProduct(STOCK_PRODUCTS.partlySoldOut)).product
        .variants?.[0]?.availableQuantity,
      PARTLY_SOLD_OUT_STOCK
    )
  })
})
