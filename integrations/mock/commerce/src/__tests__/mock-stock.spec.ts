import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { InsufficientStockError } from '@core/contracts/cart/cart'
import { ProductService } from '../services'
import { PARTLY_SOLD_OUT_STOCK, STOCK_PRODUCTS } from '../generators'
import { createCartService, enUsMockApi } from './create-cart-service'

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
