import Page from '../page'

jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: jest.fn(),
}))
jest.mock('@/features/wishlist/wishlist-page', () => ({
  WishlistPage: () => null,
}))

it.each([
  ['10000', 10_000],
  ['10001', 1],
  ['x', 1],
  [undefined, 1],
  [['2', '3'], 1],
])('reads ?page=%s as page %i', async (page, expected) => {
  const element = await Page({
    params: Promise.resolve({ variant: '~d', locale: 'en-US' }),
    searchParams: Promise.resolve({ page }),
  })
  expect(element.props.page).toBe(expected)
})
