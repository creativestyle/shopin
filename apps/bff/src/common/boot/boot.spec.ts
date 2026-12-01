import { ConfigError } from '@core/integration-kit'
import { bootable, plainBootError } from './boot'

const SECRETS = [
  'JWT_ENCRYPTION_KEY',
  'JWT_SIGNING_KEY',
  'CSRF_TOKEN_ENCRYPTION_KEY',
  'CSRF_TOKEN_SIGNING_KEY',
]

describe('boot: a configuration problem is told apart from a bug by its type', () => {
  const saved = { ...process.env }
  beforeEach(() => {
    for (const name of SECRETS) {
      process.env[name] = Buffer.alloc(32, 1).toString('base64')
    }
    delete process.env.NODE_ENV
    delete process.env.BFF_SESSION_REVOCATIONS_FILE
  })
  afterEach(() => {
    process.env = { ...saved }
  })

  it('a ConfigError is printed as a plain message, without a stack', () => {
    expect(plainBootError(new ConfigError('no store key for fr-FR'))).toMatch(
      /^BFF: cannot start:\n {2}- no store key for fr-FR\n/
    )
  })

  it('a plain Error, a TypeError and a non-error stay bugs: nothing plain to print, the stack is kept', () => {
    expect(plainBootError(new Error('no store key for fr-FR'))).toBeUndefined()
    expect(plainBootError(new TypeError('x is undefined'))).toBeUndefined()
    expect(plainBootError('boom')).toBeUndefined()
    // the message no longer decides: a prefix is only text
    expect(
      plainBootError(new Error('shopin.config: no store key for fr-FR'))
    ).toBeUndefined()
  })

  it('bootable lists the core problems and the loader’s ConfigError together, once', () => {
    delete process.env.JWT_SIGNING_KEY
    let thrown: unknown
    try {
      bootable(() => {
        throw new ConfigError(
          'shopin.config: missing env for the chosen providers'
        )
      })
    } catch (error) {
      thrown = error
    }
    const plain = plainBootError(thrown)
    expect(plain).toMatch(/^BFF: cannot start:\n/)
    expect(plain).toContain('  - missing core secrets: JWT_SIGNING_KEY')
    expect(plain).toContain('  - missing env for the chosen providers')
    expect(plain?.match(/BFF: cannot start/g)).toHaveLength(1)
  })

  it('bootable passes a bug through as it is', () => {
    const bug = new TypeError('x is undefined')
    expect(() =>
      bootable(() => {
        throw bug
      })
    ).toThrow(bug)
  })

  it('bootable returns what the loader built when nothing is wrong', () => {
    expect(bootable(() => 42)).toBe(42)
  })
})
