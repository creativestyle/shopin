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
