import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  mapFacetsFromResponse,
  mapFilterableAttributes,
} from '../mappers/product-collection'

const COLOR = {
  name: 'color',
  label: { 'en-US': 'Color', 'de-DE': 'Farbe' },
  isSearchable: true,
  type: {
    name: 'lenum',
    values: [
      { key: 'red', label: { 'en-US': 'Red', 'de-DE': 'Rot' } },
      { key: 'blue', label: { 'en-US': 'Blue', 'de-DE': 'Blau' } },
    ],
  },
}
const FIT = {
  name: 'fit',
  label: { en: 'Fit', de: 'Passform' },
  isSearchable: true,
  type: { name: 'enum', values: [{ key: 'slim', label: 'Slim fit' }] },
}
const BRAND = {
  name: 'brand',
  label: { en: 'Brand', de: 'Marke' },
  isSearchable: true,
  type: { name: 'text' },
}

const productTypes = (...attributeLists: object[][]) =>
  attributeLists.map((attributes, i) => ({
    key: `type-${i}`,
    attributes,
  })) as never

const buckets = (name: string, ...keys: string[]) => ({
  name: `${name}-facet`,
  buckets: keys.map((key) => ({ key, count: 1 })),
})

const facetsIn = (language: string) =>
  mapFacetsFromResponse(
    [
      buckets('color', 'red', 'blue'),
      buckets('fit', 'slim', 'regular'),
      buckets('brand', 'SHOPin'),
    ] as never,
    mapFilterableAttributes(
      productTypes(
        [COLOR, FIT, BRAND],
        [
          {
            ...FIT,
            type: {
              name: 'enum',
              values: [{ key: 'regular', label: 'Regular fit' }],
            },
          },
        ]
      )
    ),
    language
  )

const labels = (language: string) =>
  facetsIn(language).map(({ label, terms }) => [
    label,
    terms.map((t) => [t.term, t.label]),
  ])

describe('commercetools facet labels', () => {
  it("labels an enum's terms by their label, a localized enum's in the language, keeping the keys as terms", () => {
    assert.deepEqual(labels('de-DE'), [
      [
        'Farbe',
        [
          ['red', 'Rot'],
          ['blue', 'Blau'],
        ],
      ],
      [
        'Passform',
        [
          ['slim', 'Slim fit'],
          ['regular', 'Regular fit'],
        ],
      ],
      ['Marke', [['SHOPin', 'SHOPin']]],
    ])
    assert.deepEqual(labels('en-US'), [
      [
        'Color',
        [
          ['red', 'Red'],
          ['blue', 'Blue'],
        ],
      ],
      [
        'Fit',
        [
          ['slim', 'Slim fit'],
          ['regular', 'Regular fit'],
        ],
      ],
      ['Brand', [['SHOPin', 'SHOPin']]],
    ])
  })

  it('names a facet labelled per language without region in the language, not the first label', () => {
    assert.equal(facetsIn('de-DE')[2]?.label, 'Marke')
  })

  it("names a facet labelled in neither the language nor its base in the default language's base, not the first label", () => {
    const [fit] = mapFacetsFromResponse(
      [buckets('fit', 'slim')] as never,
      mapFilterableAttributes(
        productTypes([{ ...FIT, label: { fr: 'Coupe', en: 'Fit' } }])
      ),
      'de-DE'
    )
    assert.equal(fit?.label, 'Fit')
  })

  it('keeps a term the enum has no label for as its key', () => {
    const [color] = mapFacetsFromResponse(
      [buckets('color', 'green')] as never,
      mapFilterableAttributes(productTypes([COLOR])),
      'de-DE'
    )
    assert.deepEqual(color?.terms[0], {
      term: 'green',
      label: 'green',
      count: 1,
    })
  })
})
