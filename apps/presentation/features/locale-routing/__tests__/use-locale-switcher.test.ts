import { act, renderHook } from '@testing-library/react'
import { usePathname, useSearchParams } from 'next/navigation'
import { resolveLocalizedPath } from '../resolve-localized-path'
import { useLocaleSwitcher } from '../use-locale-switcher'

jest.mock('next/navigation')
jest.mock('../resolve-localized-path')

// jsdom's location.assign can't be replaced, only the object behind it
const impl = Object.getOwnPropertySymbols(window.location).find(
  ({ description }) => description === 'impl'
)!
const location = (
  window.location as unknown as Record<symbol, Pick<Location, 'assign'>>
)[impl]!
const assign = jest.spyOn(location, 'assign').mockImplementation(() => {})
afterEach(() => assign.mockClear())

it.each([
  ['/en/p/blue-shirt', '/de/p/blue-shirt?color=red'],
  ['/en', '/de?color=red'],
  [
    '/~mock_none_mock_mock_mock/en/c/shirts',
    '/~mock_none_mock_mock_mock/de/c/shirts?color=red',
  ],
])('keeps the path of %s when the action is refused', async (path, target) => {
  jest.mocked(usePathname).mockReturnValue(path)
  jest
    .mocked(useSearchParams)
    .mockReturnValue(new URLSearchParams('color=red') as never)
  jest.mocked(resolveLocalizedPath).mockRejectedValue(new Error('403'))
  const { result } = renderHook(() => useLocaleSwitcher())
  await act(() => result.current.switchTo('de'))
  expect(assign.mock.calls).toEqual([[target]])
})
