import { renderHook } from '@testing-library/react'
import { useLocaleSwitcher } from '../use-locale-switcher'

jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  usePathname: () => '/c/shirts',
  // On a cached page it would hand the header to client rendering
  useSearchParams: () => {
    throw new Error('useSearchParams called while rendering')
  },
}))
jest.mock('../resolve-localized-path', () => ({
  resolveLocalizedPath: jest.fn(),
}))

describe('useLocaleSwitcher', () => {
  it('renders without reading the query, which it reads on the switch', () => {
    const { result } = renderHook(() => useLocaleSwitcher())
    expect(result.current.isPending).toBe(false)
  })
})
