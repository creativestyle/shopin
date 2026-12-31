import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { fakeStores } from './fake-stores'
import { CartService } from '..'

const colorDef = {
  name: 'color',
  label: { 'en-US': 'Color', 'de-DE': 'Farbe' },
  type: { name: 'lenum' },
  level: 'Variant' as const,
}
const sizeDef = {
  name: 'size',
  label: { 'en-US': 'Size', 'de-DE': 'Größe' },
  type: { name: 'enum' },
  level: 'Variant' as const,
}

function variant(id: number, color: string, size: string) {
  return {
    id,
    sku: `sku-${id}`,
    attributes: [
      {
        name: 'color',
        value: { key: color, label: { 'en-US': color, 'de-DE': color } },
      },
      { name: 'size', value: { key: size, label: size } },
    ],
  }
}

type Variant = ReturnType<typeof variant>

function lineItem(lineVariant: Variant, line: Record<string, unknown> = {}) {
  return {
    id: 'line-1',
    productId: 'product-1',
    productSlug: { 'en-US': 'shirt', 'de-DE': 'hemd' },
    name: { 'en-US': 'Shirt', 'de-DE': 'Hemd' },
    quantity: 1,
    variant: lineVariant,
    price: {
      value: {
        centAmount: 1000,
        currencyCode: 'EUR',
        fractionDigits: 2,
        type: 'centPrecision',
      },
    },
    ...line,
  }
}

// The product projection as read with its product type expanded
function productOf(variants: Variant[]) {
  const [masterVariant, ...rest] = variants
  return {
    id: 'product-1',
    masterVariant,
    variants: rest,
    productType: {
      typeId: 'product-type',
      id: 'type-1',
      obj: { attributes: [colorDef, sizeDef] },
    },
  }
}

function createService(
  language: string,
  lineItems: unknown[],
  products: () => Promise<unknown[]> = async () => [],
  stock: unknown[] = []
) {
  const cart = {
    id: 'cart-1',
    version: 1,
    lineItems,
    totalPrice: { centAmount: 1000, currencyCode: 'EUR', fractionDigits: 2 },
  }
  const client = {
    inStoreKeyWithStoreKeyValue: (): unknown => client,
    me: () => ({
      carts: () => ({
        withId: () => ({
          get: () => ({
            execute: async () => ({ body: cart }),
          }),
        }),
      }),
    }),
  }
  const productQuery = mock.fn<(args: unknown) => unknown>(() => ({
    execute: async () => ({ body: { results: await products() } }),
  }))
  const inventoryQuery = mock.fn<(args: unknown) => unknown>(() => ({
    execute: async () => ({ body: { results: stock } }),
  }))
  const service = new CartService(
    { getClient: async () => client } as never,
    {
      getClient: () => ({
        productProjections: () => ({ get: productQuery }),
        inventory: () => ({ get: inventoryQuery }),
      }),
    } as never,
    { getCurrentLanguage: () => language } as never,
    fakeStores()
  )
  return { service, productQuery, inventoryQuery }
}

describe('CommercetoolsCartService line item variant attributes', () => {
  it('lists only the attributes that differ across the product variants', async () => {
    const red = variant(1, 'Red', 'M')
    const blue = variant(2, 'Blue', 'M')
    const { service, productQuery } = createService(
      'en-US',
      [lineItem(blue)],
      async () => [productOf([red, blue])]
    )

    const cart = await service.getCart('cart-1', { withInventory: false })

    assert.deepEqual(cart.lineItems[0]?.variantAttributes, [
      { name: 'color', label: 'Color', value: 'Blue' },
    ])
    assert.deepEqual(
      productQuery.mock.calls.map((c) => c.arguments[0]),
      [
        {
          queryArgs: {
            where: 'id in ("product-1")',
            expand: ['productType'],
            limit: 1,
          },
        },
      ]
    )
  })

  it('localizes labels from the product type', async () => {
    const red = variant(1, 'Rot', 'M')
    const blueLarge = variant(2, 'Blau', 'L')
    const { service } = createService(
      'de-DE',
      [lineItem(blueLarge)],
      async () => [productOf([red, blueLarge])]
    )

    const cart = await service.getCart('cart-1', { withInventory: false })

    assert.deepEqual(cart.lineItems[0]?.variantAttributes, [
      { name: 'color', label: 'Farbe', value: 'Blau' },
      { name: 'size', label: 'Größe', value: 'L' },
    ])
  })

  it('lists nothing for a single-variant product', async () => {
    const only = variant(1, 'Red', 'M')
    const { service } = createService('en-US', [lineItem(only)], async () => [
      productOf([only]),
    ])

    const cart = await service.getCart('cart-1', { withInventory: false })

    assert.equal(cart.lineItems[0]?.variantAttributes, undefined)
  })

  it('links the line to its product by the line item slug', async () => {
    const { service } = createService('de-DE', [
      lineItem(variant(1, 'Rot', 'M')),
    ])

    const cart = await service.getCart('cart-1', { withInventory: false })

    assert.equal(cart.lineItems[0]?.productSlug, 'hemd')
    assert.deepEqual(cart.lineItems[0]?.slugByLocale, {
      'en-US': 'shirt',
      'de-DE': 'hemd',
    })
  })

  it('keeps the cart, color/size keyed by name and no variant attributes, when the products cannot be read', async () => {
    const degraded = mock.fn()
    Object.assign(globalThis, { [Symbol.for('shopin.markDegraded')]: degraded })
    const { service } = createService(
      'en-US',
      [lineItem(variant(1, 'Red', 'M'))],
      async () => {
        throw new Error('down')
      }
    )

    const cart = await service.getCart('cart-1', { withInventory: false })

    assert.deepEqual(cart.lineItems[0]?.attributes, {
      color: 'Red',
      size: 'M',
    })
    assert.equal(cart.lineItems[0]?.variantAttributes, undefined)
    assert.equal(cart.lineItems[0]?.productSlug, 'shirt')
    assert.equal(degraded.mock.callCount(), 1)
  })

  it('caps only the line with stock, and keeps both lines’ variant labels', async () => {
    const red = variant(1, 'Red', 'M')
    const blue = variant(2, 'Blue', 'M')
    const { service, inventoryQuery } = createService(
      'en-US',
      [
        lineItem(blue, { inventoryMode: 'TrackOnly' }),
        lineItem(red, { id: 'line-2', inventoryMode: 'TrackOnly' }),
      ],
      async () => [productOf([red, blue])],
      [{ sku: 'sku-2', availableQuantity: 3 }]
    )

    const cart = await service.getCart('cart-1')

    assert.deepEqual(
      cart.lineItems.map(({ id, maxQuantity, variantAttributes }) => ({
        id,
        maxQuantity,
        variantAttributes,
      })),
      [
        {
          id: 'line-1',
          maxQuantity: 3,
          variantAttributes: [{ name: 'color', label: 'Color', value: 'Blue' }],
        },
        {
          id: 'line-2',
          maxQuantity: undefined,
          variantAttributes: [{ name: 'color', label: 'Color', value: 'Red' }],
        },
      ]
    )
    assert.equal(inventoryQuery.mock.callCount(), 1)
  })

  it('keeps the cart without a quantity cap when the stock cannot be read, marked', async () => {
    const degraded = mock.fn()
    Object.assign(globalThis, { [Symbol.for('shopin.markDegraded')]: degraded })
    const { service, inventoryQuery } = createService('en-US', [
      lineItem(variant(1, 'Red', 'M'), { inventoryMode: 'TrackOnly' }),
    ])
    inventoryQuery.mock.mockImplementation(() => {
      throw new Error('down')
    })

    const cart = await service.getCart('cart-1')

    assert.equal(cart.lineItems[0]?.maxQuantity, undefined)
    assert.equal(degraded.mock.callCount(), 1)
  })
})
