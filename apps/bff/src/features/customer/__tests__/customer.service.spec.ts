import { CustomerService } from '../customer.service'

const REQUEST = { email: 'new@example.com', currentPassword: 'secret123' }

function createService(customer: object) {
  const changeCustomerEmail = jest.fn().mockResolvedValue(customer)
  const generateEmailToken = jest
    .fn()
    .mockResolvedValue({ emailToken: 'token-1' })
  const dataSourceFactory = {
    getServices: () => ({ customerService: { changeCustomerEmail } }),
    getAuthServices: () => ({
      generateEmailTokenService: { generateEmailToken },
    }),
  }
  return {
    service: new CustomerService(dataSourceFactory as never),
    generateEmailToken,
  }
}

describe('CustomerService.changeCustomerEmail', () => {
  it('returns a verification token for the new, unverified email', async () => {
    const customer = { id: 'c1', email: REQUEST.email, isEmailVerified: false }
    const { service, generateEmailToken } = createService(customer)

    await expect(service.changeCustomerEmail(REQUEST)).resolves.toEqual({
      customer,
      emailToken: 'token-1',
    })
    expect(generateEmailToken).toHaveBeenCalledWith({ email: REQUEST.email })
  })

  it('returns no token when the email is still verified', async () => {
    const customer = { id: 'c1', email: REQUEST.email, isEmailVerified: true }
    const { service, generateEmailToken } = createService(customer)

    await expect(service.changeCustomerEmail(REQUEST)).resolves.toEqual({
      customer,
    })
    expect(generateEmailToken).not.toHaveBeenCalled()
  })
})

describe('CustomerService.revokeSession', () => {
  it("revokes the tokens through the auth integration's logout", async () => {
    const logout = jest.fn().mockResolvedValue(undefined)
    const service = new CustomerService({
      getAuthServices: () => ({ logoutService: { logout } }),
    } as never)
    const tokens = { accessToken: 'access-1', refreshToken: 'refresh-1' }

    await service.revokeSession(tokens)

    expect(logout).toHaveBeenCalledWith(tokens)
  })
})

describe('a customer with a stand-in address', () => {
  const standIn = { id: 'c1', email: 'a1b2@unverified.invalid', firstName: 'A' }
  const service = new CustomerService({
    getServices: () => ({
      customerService: {
        getCurrentCustomer: async () => standIn,
        updateCustomer: async () => standIn,
      },
    }),
  } as never)

  it('is answered without an address, on read and on update', async () => {
    await expect(service.getCurrentCustomer()).resolves.toEqual({
      ...standIn,
      email: '',
    })
    await expect(
      service.updateCustomer({ firstName: 'A', lastName: 'B' })
    ).resolves.toEqual({ ...standIn, email: '' })
  })

  it('a customer with an address of their own keeps it', async () => {
    const own = { id: 'c2', email: 'ada@example.com' }
    const plain = new CustomerService({
      getServices: () => ({
        customerService: { getCurrentCustomer: async () => own },
      }),
    } as never)

    await expect(plain.getCurrentCustomer()).resolves.toEqual(own)
  })

  it('nobody can change their address to a stand-in', async () => {
    const { service } = createService({ id: 'c1' })

    await expect(
      service.changeCustomerEmail({
        email: 'a1b2@Unverified.Invalid',
        currentPassword: 'secret123',
      })
    ).rejects.toMatchObject({ status: 400 })
  })
})
