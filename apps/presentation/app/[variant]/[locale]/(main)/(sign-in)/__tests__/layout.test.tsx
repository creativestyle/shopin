/**
 * @jest-environment node
 */
import Layout from '../layout'
import { notFound } from 'next/navigation'

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: jest.fn(),
}))
let mockStoreConfig: { signIn?: boolean } = { signIn: true }
jest.mock('@/features/store-config/get-store-config-server', () => ({
  getStoreConfig: async () => mockStoreConfig,
}))

const renderLayout = () =>
  Layout({
    params: Promise.resolve({ variant: '~shop', locale: 'en' }),
    children: 'sign-in page',
  })

describe('Sign-in pages layout', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockStoreConfig = { signIn: true }
  })

  it('renders the page while the shop has sign-in', async () => {
    await expect(renderLayout()).resolves.toBe('sign-in page')
    expect(notFound).not.toHaveBeenCalled()
  })

  it('answers 404 in a shop without sign-in', async () => {
    mockStoreConfig = { signIn: false }

    await expect(renderLayout()).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('keeps the page for a store config cached before it said whether the shop has sign-in', async () => {
    mockStoreConfig = {}

    await expect(renderLayout()).resolves.toBe('sign-in page')
  })
})
