// A shopper's browser against an app started in the test: its own cookies, a CSRF token on every write.
import assert from 'node:assert/strict'
import request from 'supertest'

/**
 * `server()` is read on each call, so a browser can be made before the app starts. `jar` shares another browser's
 * cookies: the same shopper on another app. `headers` go with every request, e.g. its Accept-Language.
 */
export function browser(server, jar = new Map(), headers = {}) {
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
            await request(server())
              .get('/bff/csrf/token')
              .set(headers)
              .set('Cookie', cookies())
          ).body.token
    return keep(
      await request(server())
        [method](path)
        .set(headers)
        .set('Cookie', cookies())
        .set('X-CSRF-Token', csrf)
        .send(body)
    )
  }
  return { jar, send }
}

/**
 * Gives the shopper's cart what payment asks for: a shipping address and a delivery method, unless it ships to several
 * addresses (`split`), and a payment method. `send`: the shopper's browser's.
 */
export async function readyToPay(send, { split = false } = {}) {
  const put = async (path, body) => {
    const response = await send('put', path, body)
    assert.equal(response.status, 200, JSON.stringify(response.body))
  }
  if (!split) {
    await put('/bff/cart/shipping-address', {
      firstName: 'Ada',
      lastName: 'Lovelace',
      streetName: 'Main Street',
      streetNumber: '1',
      postalCode: '10115',
      city: 'Berlin',
      country: 'DE',
      email: 'ada@example.com',
    })
    await put('/bff/cart/shipping-method', { shippingMethodId: 'standard' })
  }
  await put('/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
}
