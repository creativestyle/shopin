/** Which browser gets the BFF's cookies without `Secure`: WebKit on Linux, as in CI, refuses them over plain HTTP. */

import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { devices } from '@playwright/test'
import { createFaultProxy } from '../../fault-proxy/server'

const COOKIES = [
  'session=Secure; Path=/; HttpOnly; Secure; SameSite=Lax',
  'theme=dark; Path=/',
]

/** Starts a server on a free port and returns the port. */
const listen = (server: http.Server) =>
  new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve((server.address() as AddressInfo).port)
    )
  )

/** The cookies a browser with this user agent gets through the proxy. */
async function cookiesFor(userAgent: string) {
  const bff = http.createServer((_, res) =>
    res.writeHead(200, { 'set-cookie': COOKIES }).end()
  )
  const proxy = createFaultProxy({ host: '127.0.0.1', port: await listen(bff) })
  const url = `http://127.0.0.1:${await listen(proxy)}/bff/cart`
  const { headers } = await fetch(url, { headers: { 'user-agent': userAgent } })
  for (const server of [proxy, bff]) {
    server.close()
    server.closeAllConnections()
  }
  return headers.getSetCookie()
}

test('WebKit gets cookies without Secure, their other attributes kept', async () => {
  for (const device of ['iPhone 15', 'Desktop Safari']) {
    assert.deepEqual(await cookiesFor(devices[device].userAgent), [
      'session=Secure; Path=/; HttpOnly; SameSite=Lax',
      'theme=dark; Path=/',
    ])
  }
})

test('Chromium gets the cookies as the BFF sets them', async () => {
  for (const device of ['Pixel 7', 'Desktop Chrome']) {
    assert.deepEqual(await cookiesFor(devices[device].userAgent), COOKIES)
  }
})
