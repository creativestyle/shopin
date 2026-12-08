/**
 * @jest-environment node
 */
import { isSiteHttps } from '../draft-mode'

describe('isSiteHttps', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it.each([
    ['true', true],
    [' TRUE ', true],
    ['false', false],
    ['1', false],
    ['', false],
  ])('NEXT_DRAFT_MODE_HTTPS=%j → %s', (value, expected) => {
    process.env.NEXT_DRAFT_MODE_HTTPS = value
    expect(isSiteHttps()).toBe(expected)
  })

  it('is false when NEXT_DRAFT_MODE_HTTPS is unset', () => {
    delete process.env.NEXT_DRAFT_MODE_HTTPS
    expect(isSiteHttps()).toBe(false)
  })

  it('ignores FRONTEND_URL', () => {
    delete process.env.NEXT_DRAFT_MODE_HTTPS
    process.env.FRONTEND_URL = 'https://shop.example.com'
    expect(isSiteHttps()).toBe(false)
  })

  it('warns once in production when draft mode is configured but the flag is unset', () => {
    delete process.env.NEXT_DRAFT_MODE_HTTPS
    Object.assign(process.env, {
      NODE_ENV: 'production',
      NEXT_DRAFT_MODE_SECRET: 'secret',
    })
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    isSiteHttps()
    isSiteHttps()
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
