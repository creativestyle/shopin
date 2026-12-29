import { CartVersionService } from '../cart-version.service'
import { CookieService } from '../../../common/storage/cookie.service'

const CART = '7f3c1a52-0000-4000-8000-1234567890ab'

function createService(cookie?: string) {
  const res = {
    cookie: jest.fn(),
    getHeader: () => undefined,
    setHeader: () => undefined,
  }
  const cookies = cookie === undefined ? {} : { 'cart-version': cookie }
  const service = new CartVersionService(
    new CookieService({ res, cookies } as never)
  )
  return { service, res }
}

describe('CartVersionService', () => {
  it('knows the version of the cart last answered, in a cookie without the whole cart id', () => {
    const { service, res } = createService()

    service.remember({ id: CART })
    expect(res.cookie).not.toHaveBeenCalled()
    service.remember({ id: CART, version: 7 })

    expect(service.known(CART)).toBe(7)
    expect(res.cookie).toHaveBeenCalledWith(
      'cart-version',
      '567890ab.7',
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
      })
    )
  })

  it('knows nothing of another cart', () => {
    const { service } = createService('567890ab.7')

    expect(service.known(`${CART.slice(0, -1)}c`)).toBeUndefined()
  })

  it.each(['', '567890ab', '567890ab.', '567890ab.-1', '567890ab.1e3', '%'])(
    'ignores the cookie value "%s"',
    (value) => {
      expect(createService(value).service.known(CART)).toBeUndefined()
    }
  )
})
