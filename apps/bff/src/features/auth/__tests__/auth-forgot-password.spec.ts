import { AuthService } from '../auth.service'

/** An AuthService whose forgot-password integration answers `result`, with that integration's mock. */
function createService(result: object) {
  const forgotPassword = jest.fn(async () => result)
  const dataSourceFactory = {
    getAuthServices: () => ({ forgotPasswordService: { forgotPassword } }),
  }
  const service = new AuthService(
    dataSourceFactory as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never
  )
  return { service, forgotPassword }
}

describe('AuthService.forgotPassword', () => {
  it.each([
    ['a known address', { success: true, passwordResetToken: 'secret-token' }],
    ['an unknown address', { success: false }],
  ])(
    'asks the integration and answers the same for %s, passing no token on',
    async (_, result) => {
      const { service, forgotPassword } = createService(result)

      await expect(
        service.forgotPassword({ email: 'a@example.com' })
      ).resolves.toEqual({ success: true })
      expect(forgotPassword).toHaveBeenCalledWith({ email: 'a@example.com' })
    }
  )
})

describe('a stand-in address of a social sign-in', () => {
  const STAND_IN = 'a1b2c3@unverified.invalid'

  function createAuthService() {
    const calls = {
      forgotPassword: jest.fn(),
      generateEmailToken: jest.fn(),
      register: jest.fn(),
    }
    const service = new AuthService(
      {
        getAuthServices: () => ({
          forgotPasswordService: { forgotPassword: calls.forgotPassword },
          generateEmailTokenService: {
            generateEmailToken: calls.generateEmailToken,
          },
          registerService: { register: calls.register },
        }),
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )
    return { service, calls }
  }

  it('gets no password reset, as every address the same answer', async () => {
    const { service, calls } = createAuthService()

    await expect(
      service.forgotPassword({ email: STAND_IN.toUpperCase() })
    ).resolves.toEqual({ success: true })
    expect(calls.forgotPassword).not.toHaveBeenCalled()
  })

  it('gets no confirmation token, as every address the same answer', async () => {
    const { service, calls } = createAuthService()

    await expect(
      service.resendVerificationEmail({ email: STAND_IN })
    ).resolves.toEqual({ success: true })
    expect(calls.generateEmailToken).not.toHaveBeenCalled()
  })

  it('cannot sign up', async () => {
    const { service, calls } = createAuthService()

    await expect(
      service.register({
        email: STAND_IN,
        password: 'Secret123!',
        firstName: 'A',
        lastName: 'B',
        acceptTerms: true,
      })
    ).rejects.toMatchObject({ status: 400 })
    expect(calls.register).not.toHaveBeenCalled()
  })
})
