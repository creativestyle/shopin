import { labelForAttribute } from '@/lib/line-item-attributes'
import { formatItemAttributes } from '../cart-item-utils'

const translate = (key: 'item.color' | 'item.size') =>
  key === 'item.color' ? 'Colour' : 'Size'

describe('formatItemAttributes', () => {
  const labelFor = (key: string) => `label:${key}`

  it('returns an empty string when attributes are missing', () => {
    expect(formatItemAttributes(undefined, labelFor)).toBe('')
  })

  it('returns an empty string when attributes are empty', () => {
    expect(formatItemAttributes({}, labelFor)).toBe('')
  })

  it('joins labelled attributes with a separator', () => {
    expect(formatItemAttributes({ color: 'Blue', size: 'M' }, labelFor)).toBe(
      'label:color: Blue · label:size: M'
    )
  })

  it('passes the original key to labelFor', () => {
    const spy = jest.fn((key: string) => key)
    formatItemAttributes({ Color: 'Blue' }, spy)
    expect(spy).toHaveBeenCalledWith('Color')
  })

  it('translates capitalised known keys with labelForAttribute', () => {
    expect(
      formatItemAttributes({ Color: 'Blue', SIZE: 'M' }, (key) =>
        labelForAttribute(key, translate)
      )
    ).toBe('Colour: Blue · Size: M')
  })
})
