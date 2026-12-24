import { cn } from '../utils'

describe('cn', () => {
  it('keeps the focus ring given last', () => {
    expect(
      cn(
        'rounded-full focus-visible:focus-ring',
        'focus-visible:focus-ring-inset'
      )
    ).toBe('rounded-full focus-visible:focus-ring-inset')
  })

  it('replaces a focus ring only under the same variant', () => {
    expect(
      cn('focus-visible:focus-ring-overlay', 'has-focus-visible:focus-ring')
    ).toBe('focus-visible:focus-ring-overlay has-focus-visible:focus-ring')
  })

  it('still merges Tailwind classes', () => {
    expect(cn('px-2 text-sm', 'px-4')).toBe('text-sm px-4')
  })
})
