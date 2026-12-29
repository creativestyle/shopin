import express from 'express'
import { trustProxies } from '../trusted-proxies'

/** Whether Express believes a forwarded header from `address` once `value` is set. */
function trusts(value: string | undefined, address: string): boolean {
  const app = express()
  trustProxies(app, value)
  const trust = app.get('trust proxy fn') as (a: string, hop: number) => boolean
  return trust(address, 0)
}

describe('trustProxies', () => {
  it.each([undefined, '', '  '])('trusts nothing for %p', (value) => {
    expect(trusts(value, '127.0.0.1')).toBe(false)
  })

  it.each([
    ['203.0.113.7', '203.0.113.7', '203.0.113.8'],
    ['loopback, 10.0.0.0/8', '10.1.2.3', '192.168.0.1'],
    ['loopback,10.0.0.0/8', '127.0.0.1', '11.0.0.1'],
    ['uniquelocal', '192.168.0.1', '203.0.113.7'],
    ['linklocal', '169.254.1.1', '10.0.0.1'],
    ['2001:db8::/32', '2001:db8:1::1', '2001:db9::1'],
  ])('%p trusts %s and not %s', (value, trusted, stranger) => {
    expect(trusts(value, trusted)).toBe(true)
    expect(trusts(value, stranger)).toBe(false)
  })

  // 1 would be read as the address 0.0.0.1: a hop count is not supported
  it.each(['1', 'true', 'router.internal', '10.0.0.0/99', '0.0.0.0/0'])(
    'refuses %p, naming the setting and the entry',
    (entry) => {
      const refused = () => trusts(`loopback, ${entry}`, '127.0.0.1')
      expect(refused).toThrow('BFF_TRUSTED_PROXIES')
      expect(refused).toThrow(`"${entry}"`)
    }
  )

  it('refuses an empty entry', () => {
    expect(() => trusts('loopback,', '127.0.0.1')).toThrow(
      'BFF_TRUSTED_PROXIES'
    )
  })
})
