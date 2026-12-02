import { hashPassword, onSignIn, signedIn, verifyPassword } from '..'

const PASSWORD = 'Secret123!'

describe('mock password hashing', () => {
  it('salts every hash and verifies only the right password', async () => {
    const first = await hashPassword(PASSWORD)

    expect(await hashPassword(PASSWORD)).not.toBe(first)
    await expect(verifyPassword(first, PASSWORD)).resolves.toBe(true)
    await expect(verifyPassword(first, 'wrong')).resolves.toBe(false)
  })
})

describe('mock sign-in hook', () => {
  it('passes the guest session and the customer to every listener', () => {
    const calls: string[] = []
    onSignIn((guest, customer) => calls.push(`carts ${guest} ${customer}`))
    onSignIn((guest, customer) => calls.push(`orders ${guest} ${customer}`))

    signedIn('session-1', 'customer-1')

    expect(calls).toEqual([
      'carts session-1 customer-1',
      'orders session-1 customer-1',
    ])
  })
})
