import { labelForAttribute } from '@/lib/line-item-attributes'
import { formatItemAttributes } from '../cart-item-utils'

const translate = (key: 'item.color' | 'item.size') =>
  key === 'item.color' ? 'Colour' : 'Size'

describe('formatItemAttributes', () => {
  const labelFor = (key: string) => `label:${key}`

  it('returns an empty string when attributes are missing', () => {
    expect(formatItemAttributes({}, labelFor)).toBe('')
  })

  it('returns an empty string when attributes are empty', () => {
    expect(formatItemAttributes({ attributes: {} }, labelFor)).toBe('')
  })

  it('joins labelled attributes with a separator', () => {
    expect(
      formatItemAttributes(
        { attributes: { color: 'Blue', size: 'M' } },
        labelFor
      )
    ).toBe('label:color: Blue · label:size: M')
  })

  it('passes the original key to labelFor', () => {
    const spy = jest.fn((key: string) => key)
    formatItemAttributes({ attributes: { Color: 'Blue' } }, spy)
    expect(spy).toHaveBeenCalledWith('Color')
  })

  it('translates capitalised known keys with labelForAttribute', () => {
    expect(
      formatItemAttributes(
        { attributes: { Color: 'Blue', SIZE: 'M' } },
        (key) => labelForAttribute(key, translate)
      )
    ).toBe('Colour: Blue · Size: M')
  })

  it('prefers the platform variant attributes with their labels', () => {
    const spy = jest.fn((key: string) => key)
    expect(
      formatItemAttributes(
        {
          attributes: { color: 'Blue' },
          variantAttributes: [
            { name: 'demo_size', label: 'Size', value: 'S' },
            { name: 'demo_color', label: 'Colour', value: 'Sunburst' },
          ],
        },
        spy
      )
    ).toBe('Size: S · Colour: Sunburst')
    expect(spy).not.toHaveBeenCalled()
  })
})
