import { AuthService } from '../auth.service'

/** An AuthService whose forgot-password integration answers `result`. */
function createService(result: object) {
  const dataSourceFactory = {
    getAuthServices: () => ({
      forgotPasswordService: { forgotPassword: async () => result },
    }),
  }
  return new AuthService(
    dataSourceFactory as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never
  )
}

describe('AuthService.forgotPassword', () => {
  it.each([
    ['a known address', { success: true, passwordResetToken: 'secret-token' }],
    ['an unknown address', { success: false }],
  ])('answers the same for %s and passes no token on', async (_, result) => {
    await expect(
      createService(result).forgotPassword({ email: 'a@example.com' })
    ).resolves.toEqual({ success: true })
  })
})
