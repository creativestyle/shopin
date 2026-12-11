// A shopper's browser against an app started in the test: its own cookies, a CSRF token on every write.
import request from 'supertest'

/**
 * `server()` is read on each call, so a browser can be made before the app starts. `jar` shares another browser's
 * cookies: the same shopper on another app.
 */
export function browser(server, jar = new Map()) {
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
              .set('Cookie', cookies())
          ).body.token
    return keep(
      await request(server())
        [method](path)
        .set('Cookie', cookies())
        .set('X-CSRF-Token', csrf)
        .send(body)
    )
  }
  return { jar, send }
}
