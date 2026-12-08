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
