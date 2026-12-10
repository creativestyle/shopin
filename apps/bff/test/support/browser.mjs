// A shopper's browser against a BFF started in-process (NestFactory), for the boot tests.
import { randomBytes } from 'node:crypto'
import request from 'supertest'

/** A browser with its own cookies, sending to `app`; `jar` shares the cookies of another one (another BFF, same shopper). */
export function browser(app, jar = new Map()) {
  const send = async (method, path, body) => {
    const cookies = () => [...jar].map(([n, v]) => `${n}=${v}`).join('; ')
    const keep = (response) => {
      for (const cookie of response.headers['set-cookie'] ?? []) {
        const [name, value] = cookie.split(';')[0].split('=')
        jar.set(name, value)
      }
      return response
    }
    const csrf =
      method === 'get'
        ? ''
        : keep(
            await request(app.getHttpServer())
              .get('/bff/csrf/token')
              .set('Cookie', cookies())
          ).body.token
    return keep(
      await request(app.getHttpServer())
        [method](path)
        .set('Cookie', cookies())
        .set('X-CSRF-Token', csrf)
        .send(body)
    )
  }
  return {
    jar,
    send,
    lineItems: async () =>
      (await send('get', '/bff/cart')).body?.lineItems?.length ?? 0,
    cartId: async () => (await send('get', '/bff/cart')).body?.id,
    addItem: (productId = 'p-1') =>
      send('post', '/bff/cart/items', { productId }),
    /** Back from the pretend page; `result` is the shopper's choice there, if any. */
    returnFrom: async (paymentId, result) =>
      (
        await send('post', '/bff/payment/return', {
          paymentId,
          params: result ? { result } : undefined,
        })
      ).body,
    orders: async () => (await send('get', '/bff/order')).body.total,
    signUpAndIn: async () => {
      const email = `payment-${randomBytes(4).toString('hex')}@example.com`
      const password = 'Secret123!'
      const { body } = await send('post', '/bff/auth/register', {
        firstName: 'Ada',
        lastName: 'Lovelace',
        email,
        password,
        acceptTerms: true,
      })
      await send('post', '/bff/auth/confirm-email', {
        tokenValue: body.emailToken,
      })
      await send('post', '/bff/auth/login', { email, password })
    },
  }
}
