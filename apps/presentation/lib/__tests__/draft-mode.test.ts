/**
 * @jest-environment node
 */
import { isSiteHttps } from '../draft-mode'

function setNodeEnv(value: string) {
  Object.assign(process.env, { NODE_ENV: value })
}

function setFlag(value: string | undefined) {
  if (value === undefined) {
    delete process.env.NEXT_DRAFT_MODE_HTTPS
  } else {
    process.env.NEXT_DRAFT_MODE_HTTPS = value
  }
}

// Fresh module per call, so the warn-once flag starts unset.
function loadIsSiteHttps(): typeof isSiteHttps {
  let fn: typeof isSiteHttps | undefined
  jest.isolateModules(() => {
    fn = (require('../draft-mode') as { isSiteHttps: typeof isSiteHttps })
      .isSiteHttps
  })
  return fn!
}

describe('isSiteHttps', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv }
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it.each([
    ['true', true],
    [' TRUE ', true],
    ['false', false],
    [' False ', false],
  ])('NEXT_DRAFT_MODE_HTTPS=%j → %s in any environment', (value, expected) => {
    setFlag(value)
    for (const env of ['production', 'development', 'test']) {
      setNodeEnv(env)
      expect(isSiteHttps()).toBe(expected)
    }
  })

  it.each([[undefined], [''], ['1']])(
    'defaults to true in production when NEXT_DRAFT_MODE_HTTPS=%j',
    (value) => {
      jest.spyOn(console, 'warn').mockImplementation(() => {})
      setFlag(value)
      setNodeEnv('production')
      expect(isSiteHttps()).toBe(true)
    }
  )

  it.each(['development', 'test'])('defaults to false in %s', (env) => {
    setFlag(undefined)
    setNodeEnv(env)
    expect(isSiteHttps()).toBe(false)
  })

  it('ignores FRONTEND_URL', () => {
    setFlag(undefined)
    setNodeEnv('development')
    process.env.FRONTEND_URL = 'https://shop.example.com'
    expect(isSiteHttps()).toBe(false)
  })

  it('warns once with the fallback when the value is neither true nor false', () => {
    const fresh = loadIsSiteHttps()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    setFlag('flase')
    setNodeEnv('production')
    expect(fresh()).toBe(true)
    fresh()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(
      'NEXT_DRAFT_MODE_HTTPS="flase" is neither true nor false; using true (the production default).'
    )
  })

  it.each([['true'], ['false'], [''], [undefined]])(
    'stays quiet when NEXT_DRAFT_MODE_HTTPS=%j',
    (value) => {
      const fresh = loadIsSiteHttps()
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
      setFlag(value)
      setNodeEnv('production')
      fresh()
      expect(warn).not.toHaveBeenCalled()
    }
  )
})
