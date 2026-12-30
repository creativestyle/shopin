import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mapAttributeFields } from '../mappers/algolia-attributes'
import { buildAlgoliaFacetFilters } from '../mappers/algolia-query-utils'

const LANGUAGES = ['en-US', 'de-DE']

describe('mapAttributeFields', () => {
  it("indexes an enum value's label, as category pages show it, not its key", () => {
    const fields = mapAttributeFields(
      [
        {
          attributes: [
            { name: 'fit', value: { key: 'slim', label: 'Slim fit' } },
          ],
        },
        {
          attributes: [{ name: 'fit', value: { key: 'wide', label: 'Wide' } }],
        },
      ],
      [{ name: 'fit', fieldType: 'enum' }],
      LANGUAGES
    )

    assert.deepEqual(fields, { attr_fit: ['Slim fit', 'Wide'] })
  })

  it("indexes a localized enum value's label per language", () => {
    const fields = mapAttributeFields(
      [
        {
          attributes: [
            {
              name: 'fit',
              value: {
                key: 'slim',
                label: { 'en-US': 'Slim fit', 'de-DE': 'Schmal' },
              },
            },
          ],
        },
      ],
      [{ name: 'fit', fieldType: 'lenum' }],
      LANGUAGES
    )

    assert.deepEqual(fields, {
      attr_fit_en_US: ['Slim fit'],
      attr_fit_de_DE: ['Schmal'],
    })
  })

  it('indexes localized text per language and other values as they are, each value once', () => {
    const fields = mapAttributeFields(
      [
        {
          attributes: [
            { name: 'material', value: { 'en-US': 'Wool', 'de-DE': 'Wolle' } },
            { name: 'size', value: 'M' },
          ],
        },
        { attributes: [{ name: 'size', value: 'M' }] },
        { attributes: [] },
      ],
      [
        { name: 'material', fieldType: 'ltext' },
        { name: 'size', fieldType: 'text' },
      ],
      LANGUAGES
    )

    assert.deepEqual(fields, {
      attr_material_en_US: ['Wool'],
      attr_material_de_DE: ['Wolle'],
      attr_size: ['M'],
    })
  })

  it('filters on the value a facet term carries, the indexed label', () => {
    const fields = mapAttributeFields(
      [
        {
          attributes: [
            { name: 'fit', value: { key: 'slim', label: 'Slim fit' } },
          ],
        },
      ],
      [{ name: 'fit', fieldType: 'enum' }],
      LANGUAGES
    )
    // A facet's terms are the indexed values; the URL carries the term the shopper picked
    const [term] = fields.attr_fit

    assert.deepEqual(
      buildAlgoliaFacetFilters(
        { fit: [term] },
        [{ name: 'fit', label: { 'en-US': 'Fit' }, fieldType: 'enum' }],
        'en_US'
      ),
      [['attr_fit:Slim fit']]
    )
  })
})
