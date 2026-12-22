/**
 * @jest-environment node
 */
import { headers } from 'next/headers'
import { getRequestLogger, isSyntheticRequest } from '../logger-context'

jest.mock('next/headers', () => ({ headers: jest.fn(), cookies: jest.fn() }))

const requestHeaders = headers as unknown as jest.Mock

describe('isSyntheticRequest', () => {
  it.each([
    ['1', true],
    ['true', false],
    [null, false],
  ])('header %p → %p', async (value, expected) => {
    requestHeaders.mockResolvedValue(
      new Headers(value === null ? {} : { 'x-synthetic-traffic': value })
    )

    await expect(isSyntheticRequest()).resolves.toBe(expected)
  })

  it('is false where there is no request (build time)', async () => {
    requestHeaders.mockRejectedValue(new Error('outside a request scope'))

    await expect(isSyntheticRequest()).resolves.toBe(false)
  })
})

describe('getRequestLogger', () => {
  it.each([
    ['1', true],
    ['true', undefined],
    [null, undefined],
  ])('header %p → every line binds synthetic %p', async (value, synthetic) => {
    requestHeaders.mockResolvedValue(
      new Headers(value === null ? {} : { 'x-synthetic-traffic': value })
    )

    expect((await getRequestLogger()).bindings().synthetic).toBe(synthetic)
  })
})
