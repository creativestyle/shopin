import { labelForAttribute } from '../line-item-attributes'

const translate = (key: 'item.color' | 'item.size') =>
  key === 'item.color' ? 'Colour' : 'Size'

describe('labelForAttribute', () => {
  it('translates known keys', () => {
    expect(labelForAttribute('color', translate)).toBe('Colour')
    expect(labelForAttribute('size', translate)).toBe('Size')
  })

  it('translates known keys case-insensitively', () => {
    expect(labelForAttribute('Color', translate)).toBe('Colour')
    expect(labelForAttribute('SIZE', translate)).toBe('Size')
  })

  it('returns unknown keys unchanged', () => {
    expect(labelForAttribute('Material', translate)).toBe('Material')
  })
})
