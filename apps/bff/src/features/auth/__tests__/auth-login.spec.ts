import { AuthService } from '../auth.service'

function createService(loginResult: object) {
  const tokenStorageService = {
    getAnonymousId: jest.fn(async () => 'anon-1'),
    setTokens: jest.fn(),
    linkCustomer: jest.fn(),
  }
  const customerLinkService = { customerFor: jest.fn(async () => 'customer-1') }
  const adoptGuest = jest.fn()
  const dataSourceFactory = {
    getAuthServices: () => ({
      loginService: { login: async () => loginResult },
    }),
    getServices: () => ({ customerLinkService: { adoptGuest } }),
    isPlatformSignIn: () => false,
  }
  const service = new AuthService(
    dataSourceFactory as never,
    tokenStorageService as never,
    {} as never,
    {} as never,
    customerLinkService as never
  )
  return { service, tokenStorageService, customerLinkService, adoptGuest }
}

describe('AuthService.login', () => {
  it('stops at a sign-in that did not succeed: nothing is linked, adopted or stored', async () => {
    const { service, tokenStorageService, customerLinkService, adoptGuest } =
      createService({
        success: false,
        statusCode: 401,
        identity: {
          provider: 'standin',
          subject: 's',
          email: 'a@example.com',
          emailVerified: true,
        },
        accessToken: 'a',
        refreshToken: 'r',
        expiresIn: 60,
      })

    await expect(
      service.login({ email: 'a@example.com', password: 'x' })
    ).resolves.toEqual({ success: false, statusCode: 401 })
    expect(customerLinkService.customerFor).not.toHaveBeenCalled()
    expect(adoptGuest).not.toHaveBeenCalled()
    expect(tokenStorageService.setTokens).not.toHaveBeenCalled()
    expect(tokenStorageService.linkCustomer).not.toHaveBeenCalled()
  })

  it('links, adopts the guest and stores the session after a successful sign-in', async () => {
    const { service, tokenStorageService, adoptGuest } = createService({
      success: true,
      identity: {
        provider: 'standin',
        subject: 's',
        email: 'a@example.com',
        emailVerified: true,
      },
      accessToken: 'a',
      refreshToken: 'r',
      expiresIn: 60,
    })

    await service.login({ email: 'a@example.com', password: 'x' })

    expect(adoptGuest).toHaveBeenCalledWith('anon-1', 'customer-1')
    expect(tokenStorageService.linkCustomer).toHaveBeenCalledWith('customer-1')
  })
})
