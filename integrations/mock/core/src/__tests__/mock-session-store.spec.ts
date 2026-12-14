import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { hashPassword, onSignIn, signedIn, verifyPassword } from '..'

const PASSWORD = 'Secret123!'

describe('mock password hashing', () => {
  it('salts every hash and verifies only the right password', async () => {
    const first = await hashPassword(PASSWORD)

    assert.notEqual(await hashPassword(PASSWORD), first)
    assert.equal(await verifyPassword(first, PASSWORD), true)
    assert.equal(await verifyPassword(first, 'wrong'), false)
  })
})

describe('mock sign-in hook', () => {
  it('passes the guest session and the customer to every listener', () => {
    const calls: string[] = []
    onSignIn((guest, customer) => calls.push(`carts ${guest} ${customer}`))
    onSignIn((guest, customer) => calls.push(`orders ${guest} ${customer}`))

    signedIn('session-1', 'customer-1')

    assert.deepEqual(calls, [
      'carts session-1 customer-1',
      'orders session-1 customer-1',
    ])
  })
})
