import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import { ProductResponseSchema } from '@core/contracts/product/product'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { PRODUCT_ATTRIBUTE_GROUPS } from '@integrations/commercetools-core'
import { descriptionToRichText } from '../helpers/description-to-rich-text'
import { fetchAttributeGroups } from '../helpers/fetch-attribute-groups'
import { mapProductAttributes } from '../mappers/product-attributes'
import type { ProductProjectionApiResponse } from '../schemas/product-projection'
import type { ProductTailoringDataApiResponse } from '../schemas/product-tailoring'
import { ProductService } from '../services/product.service'
import { fakeStores } from './fake-stores'
import { fakeTailoredSlugs, tailoring, tailoringApi } from './fake-tailoring'

type Attributes = Record<string, unknown>
const listed = (values: Attributes = {}) =>
  Object.entries(values).map(([name, value]) => ({ name, value }))

/** A group as the API answers it, its attributes by name */
const group = (key: string, ...attributes: string[]) => ({
  id: `id-${key}`,
  key,
  name: { 'en-US': `Group ${key}`, 'de-DE': `Gruppe ${key}` },
  attributes: attributes.map((name) => ({ key: name })),
})
const definition = (name: string, type: object, inputHint = 'SingleLine') => ({
  name,
  type: type as { name: string },
  label: { 'en-US': `Label ${name}`, 'de-DE': `Name ${name}` },
  inputHint,
})
const DEFINITIONS = [
  definition('fit', { name: 'ltext' }),
  definition('care', { name: 'ltext' }, 'MultiLine'),
  definition('fabric', { name: 'text' }),
  definition('purchasePrice', { name: 'text' }),
]

/** A product with these product-level attributes, and with those of its two variants */
function product(
  values: Attributes,
  definitions = DEFINITIONS,
  variants: [Attributes?, Attributes?] = []
): ProductProjectionApiResponse {
  const obj = { attributes: definitions }
  return {
    id: 'product-1',
    createdAt: '2020-01-01T00:00:00.000Z',
    name: { 'de-DE': 'Hemd' },
    slug: { 'de-DE': 'hemd' },
    attributes: listed(values),
    productType: { typeId: 'product-type', id: 'pt', obj },
    masterVariant: { id: 1, sku: 'SKU-1', attributes: listed(variants[0]) },
    variants: [{ id: 2, sku: 'SKU-2', attributes: listed(variants[1]) }],
  } as ProductProjectionApiResponse
}

/** Names the groups the shop shows, for one test */
const shown = PRODUCT_ATTRIBUTE_GROUPS as string[]
const show = (...keys: string[]) => shown.push(...keys)
afterEach(() => {
  shown.length = 0
  mock.restoreAll()
  mock.timers.reset()
})

/** A client of its own, whose group reads answer `answers` in order, the last one again */
function groupsClient(...answers: (object[] | Error)[]) {
  const execute = mock.fn(async () => {
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!
    if (answer instanceof Error) {
      throw answer
    }
    return { body: { results: answer } }
  })
  const client = { attributeGroups: () => ({ get: () => ({ execute }) }) }
  return { client, execute }
}

describe('product attributes for the page', () => {
  /** As the page of the second variant shows them */
  const mapped = (
    groups: ReturnType<typeof group>[],
    of: ProductProjectionApiResponse,
    language = 'en-US',
    tailored?: ProductTailoringDataApiResponse
  ) => mapProductAttributes(groups, of, of.variants![0]!, tailored, language)

  /** The value shown for an attribute of the type (`set:text`: a set of texts), `undefined` when it is left out */
  const value = (type: string, raw: unknown, language: string) => {
    const [name, elementType] = type.split(':')
    const typed = definition('a', {
      name,
      ...(elementType && { elementType: { name: elementType } }),
    })
    const [shownGroup] = mapped(
      [group('g', 'a')],
      product({ a: raw }, [typed]),
      language
    ).attributeGroups
    const shownValue = shownGroup?.attributes[0]!.value
    return typeof shownValue === 'string'
      ? shownValue.replace(/[\u00a0\u202f]/g, ' ')
      : shownValue
  }

  const lining = 'Outer: 80% cotton, lining: 20% polyester'
  const wool = { 'en-US': 'Wool', 'de-DE': 'Wolle' }
  const cents = { type: 'centPrecision', centAmount: 123456, fractionDigits: 2 }
  const euros = { ...cents, currencyCode: 'EUR' }
  const evening = '2026-03-01T22:30:00.000Z'
  for (const [type, raw, en, de] of [
    ['text', 'Slim', 'Slim', 'Slim'],
    ['ltext', wool, 'Wool', 'Wolle'],
    ['text', lining, lining, lining],
    ['text', 'Black: #000000', 'Black', 'Black'],
    ['text', 'Black: rgb(0, 0, 0)', 'Black', 'Black'],
    [
      'text',
      '#304 stainless steel',
      '#304 stainless steel',
      '#304 stainless steel',
    ],
    ['text', 'Grit: #240', 'Grit: #240', 'Grit: #240'],
    ['enum', { key: 'x', label: 'Extra' }, 'Extra', 'Extra'],
    ['enum', { key: 'x', label: 'Ratio 1:1' }, 'Ratio 1:1', 'Ratio 1:1'],
    ['lenum', { key: 'w', label: wool }, 'Wool', 'Wolle'],
    ['boolean', false, false, false],
    ['number', 1234.56789, '1,234.56789', '1.234,56789'],
    ['money', euros, '€1,234.56', '1.234,56 €'],
    ['date', '2026-03-01', 'Mar 1, 2026', '01.03.2026'],
    ['datetime', evening, 'Mar 1, 2026, 10:30 PM', '01.03.2026, 22:30'],
    ['time', '09:15:00.000', '09:15', '09:15'],
    ['set:number', [1.5, 2], '1.5, 2', '1,5, 2'],
    ['set:text', ['1:1', '4:3'], '1:1, 4:3', '1:1, 4:3'],
  ] as const) {
    it(`shows ${JSON.stringify(raw)} of type ${type} in the language`, () => {
      assert.equal(value(type, raw, 'en-US'), en)
      assert.equal(value(type, raw, 'de-DE'), de)
    })
  }

  for (const [type, raw] of [
    ['reference', { typeId: 'product', id: 'secret' }],
    ['nested', [{ name: 'x', value: 'secret' }]],
    ['set:reference', [{ id: 'secret' }]],
    ['text', ' '],
    ['text', '#000000'],
    ['set:text', []],
    ['date', 'soon'],
    ['text', null],
  ] as const) {
    it(`leaves out ${JSON.stringify(raw)} of type ${type}, and its group with it`, () => {
      assert.equal(value(type, raw, 'en-US'), undefined)
    })
  }

  it("keeps the groups' and their attributes' order, labelled in the language, each attribute once", () => {
    const { attributeGroups } = mapped(
      [group('b', 'fit', 'fabric'), group('a', 'fabric', 'fit')],
      product({ fabric: 'Twill', fit: { 'de-DE': 'Schmal' } }),
      'de-DE'
    )

    assert.deepEqual(attributeGroups, [
      {
        key: 'b',
        label: 'Gruppe b',
        attributes: [
          { name: 'fit', label: 'Name fit', value: 'Schmal' },
          { name: 'fabric', label: 'Name fabric', value: 'Twill' },
        ],
      },
    ])
  })

  it('makes a multi-line text a section of its own, as rich text', () => {
    const care = '<ul><li>Wash cold</li></ul>'

    assert.deepEqual(
      mapped([group('a', 'care')], product({ care: { 'en-US': care } })),
      {
        attributeGroups: [],
        contentSections: [
          { title: 'Label care', content: descriptionToRichText(care) },
        ],
      }
    )
  })

  it("takes the selected variant's values over the product's, and the store's tailored ones over both", () => {
    const of = product({ fit: { 'en-US': 'own' }, fabric: 'own' }, undefined, [
      { fabric: 'first' },
      { fabric: 'second' },
    ])
    const fabric = (tailored?: ProductTailoringDataApiResponse) =>
      mapped(
        [group('a', 'fit', 'fabric')],
        of,
        'en-US',
        tailored
      ).attributeGroups[0]!.attributes.map((a) => a.value)
    const store = listed({ fabric: 'store' })

    assert.deepEqual(fabric(), ['own', 'second'])
    assert.deepEqual(
      fabric({ attributes: listed({ fit: { 'en-US': 'store' } }) }),
      ['store', 'second']
    )
    for (const [match, expected] of [
      [{ id: 2 }, 'store'],
      [{ sku: 'SKU-2' }, 'store'],
      [{ id: 1, sku: 'SKU-2' }, 'second'],
    ] as const) {
      assert.deepEqual(
        fabric({ variants: [{ ...match, attributes: store }] }),
        ['own', expected],
        JSON.stringify(match)
      )
    }
  })

  /** What the German page shows of the attribute when the store's tailoring sets it to `tailored` */
  const tailoredTo = (name: string, own: unknown, tailored: unknown) =>
    mapped([group('a', name)], product({ [name]: own }), 'de-DE', {
      attributes: listed({ [name]: tailored }),
    }).attributeGroups[0]?.attributes[0]?.value

  it("keeps the product's text in a language the tailoring does not set", () => {
    const own = { 'en-US': 'Slim', 'de-DE': 'Schmal' }
    assert.equal(tailoredTo('fit', own, { 'en-US': 'Store' }), 'Schmal')
  })

  it("keeps the product's text where the tailored one is empty", () => {
    const own = { 'de-DE': 'Schmal' }
    assert.equal(tailoredTo('fit', own, { 'de-DE': '' }), 'Schmal')
    assert.equal(tailoredTo('fabric', 'Twill', ''), 'Twill')
  })
})

describe('the attribute groups the shop shows', () => {
  const keys = async (client: object) =>
    (await fetchAttributeGroups(client as never)).map((g) => g.key)
  let warn: ReturnType<typeof silence>
  const silence = () => mock.method(Logger.prototype, 'warn', () => {})
  beforeEach(() => {
    warn = silence()
    mock.timers.enable({ apis: ['Date'] })
  })

  it('are none, without a request, while the shop names none', async () => {
    const { client, execute } = groupsClient([group('a')])

    assert.deepEqual(await keys(client), [])
    assert.equal(execute.mock.callCount(), 0)
  })

  it('are the named ones in the named order; one the project lacks is logged by name', async () => {
    show('b', 'gone', 'a')
    const { client } = groupsClient([group('a'), group('internal'), group('b')])

    assert.deepEqual(await keys(client), ['b', 'a'])
    assert.equal(warn.mock.callCount(), 1)
    assert.match(String(warn.mock.calls[0]!.arguments[0]), /"gone"/)
  })

  it('are read once in 5 minutes, also for pages asking at the same time', async () => {
    show('a', 'b')
    const { client, execute } = groupsClient([group('a')], [group('b')])

    await Promise.all([keys(client), keys(client)])
    mock.timers.tick(5 * 60_000 - 1)
    assert.deepEqual(await keys(client), ['a'])
    assert.equal(execute.mock.callCount(), 1)
    mock.timers.tick(1)
    assert.deepEqual(await keys(client), ['b'])
  })

  it('stay the last good ones while reads fail, tried again after 60 seconds', async () => {
    show('a', 'b')
    const down = new Error('down')
    const { client, execute } = groupsClient([group('a')], down, down, [
      group('b'),
    ])

    await keys(client)
    mock.timers.tick(5 * 60_000)
    assert.deepEqual(await keys(client), ['a'])
    mock.timers.tick(60_000 - 1)
    assert.deepEqual(await keys(client), ['a'])
    assert.equal(execute.mock.callCount(), 2)
    mock.timers.tick(1)
    assert.deepEqual(await keys(client), ['a'], 'after a second failure too')
    mock.timers.tick(60_000)
    assert.deepEqual(await keys(client), ['b'])
    const logged = 'Failed to read commercetools attribute groups.'
    assert.ok(calledWith(warn, { err: down }, logged))
  })
})

describe("the product page's answer", () => {
  const values = {
    fit: { 'de-DE': 'Schmal' },
    care: { 'de-DE': 'Kalt waschen' },
    purchasePrice: 'secret 4.20',
  }

  async function answer(groups: object[] | Error, tailored: object[] = []) {
    const { client } = groupsClient(groups)
    const found = { body: { results: [product(values)] } }
    const api = {
      productProjections: () => ({
        get: () => ({ execute: async () => found }),
      }),
      ...tailoringApi({ products: [tailored] }).api,
      ...client,
    }
    const service = new ProductService(
      api as never,
      { getCurrentLanguage: () => 'de-DE' } as never,
      fakeStores(),
      fakeTailoredSlugs(api)
    )
    const page = await service.getProduct('hemd')
    ProductResponseSchema.parse(page)
    return page
  }

  it('holds the shown groups with the tailored values, and nothing of a group the shop does not name', async () => {
    show('material')
    const page = await answer(
      [group('material', 'fit', 'care'), group('internal', 'purchasePrice')],
      [
        tailoring('t-1', 'product-1', {
          description: { 'de-DE': '<p>Berlin</p>' },
          attributes: listed({ care: { 'de-DE': 'Nur lüften' } }),
        }),
      ]
    )

    assert.partialDeepStrictEqual(page.product, {
      description: descriptionToRichText('Berlin'),
      attributeGroups: [
        { key: 'material', attributes: [{ name: 'fit', value: 'Schmal' }] },
      ],
      contentSections: [
        { title: 'Name care', content: descriptionToRichText('Nur lüften') },
      ],
    })
    assert.doesNotMatch(JSON.stringify(page), /secret|purchasePrice|internal/)
  })

  it('is the product without attributes when the group read is refused', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    show('material')
    const { product: found } = await answer(new Error('insufficient_scope'))

    assert.equal(found.name, 'Hemd')
    assert.deepEqual(found.attributeGroups, [])
    assert.deepEqual(found.contentSections, [])
  })
})
