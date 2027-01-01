import { AuthController } from '../auth.controller'

const REQUEST = {
  email: 'a@example.com',
  password: 'secret123',
  firstName: 'Ada',
  lastName: 'Lovelace',
  acceptTerms: true,
}

/** A service that records every call made on it, by name. */
function recorder(name: string, calls: string[]) {
  return new Proxy(
    {},
    {
      get: (_, method) => async () => {
        calls.push(`${name}.${String(method)}`)
      },
    }
  )
}

function createController(result: object) {
  const calls: string[] = []
  const authService = { register: jest.fn(async () => result) }
  const controller = new AuthController(
    authService as never,
    recorder('cartService', calls) as never,
    recorder('cartIdService', calls) as never,
    recorder('wishlistService', calls) as never,
    recorder('wishlistIdService', calls) as never,
    { log: jest.fn() } as never,
    recorder('signInAttempts', calls) as never
  )
  return { controller, calls }
}

describe('AuthController.register', () => {
  it.each([
    ['a sign-up', { success: true, emailToken: 'token' }],
    ['a refused sign-up', { success: false, statusCode: 409 }],
  ])(
    'touches no cart or wishlist id after %s: the guest keeps theirs, no signed-in one is set',
    async (_, result) => {
      const { controller, calls } = createController(result)

      await expect(
        controller.register({ headers: {} } as never, REQUEST)
      ).resolves.toEqual(result)
      expect(calls).toEqual([])
    }
  )
})
