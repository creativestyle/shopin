// The built BFF's log while an unverified social sign-in gets a stand-in address: no line names it, also at debug.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import request from 'supertest'
import { skip, startBff } from './support/start-bff.mjs'
import { browser } from './support/browser.mjs'

test(
  'no log line names the stand-in address of an unverified social sign-in',
  { skip },
  async (t) => {
    const { url, lines, stop } = await startBff({
      MOCK_AUTH_TEST_PROVIDER: 'true',
      LOG_LEVEL: 'debug',
    })
    t.after(stop)
    const shopper = browser(() => url.replace(/\/bff$/, ''))
    await shopper.send('post', '/bff/cart/items', { productId: 'p-log' })
    const started = await shopper.send(
      'post',
      '/bff/auth/social/test-provider/start',
      {}
    )
    const state = new URL(started.body.url, `${url}/`).searchParams.get('state')
    const email = `logs-${randomBytes(4).toString('hex')}@example.com`
    const answer = await request(url.replace(/\/bff$/, '')).get(
      `/bff/mock-auth/social/authorize?${new URLSearchParams({ state, email })}`
    )
    const params = Object.fromEntries(
      new URL(answer.headers.location).searchParams
    )

    const completed = await shopper.send(
      'post',
      '/bff/auth/social/test-provider/complete',
      { params }
    )
    await shopper.send('get', '/bff/customer/me')
    await shopper.send('put', '/bff/customer/me', {
      firstName: 'Log',
      lastName: 'Check',
    })

    assert.equal(completed.status, 200, JSON.stringify(completed.body))
    // the request lines are written as the answers go out
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.ok(lines.length > 0)
    assert.deepEqual(
      lines.filter((line) => /unverified\.invalid/i.test(line)),
      []
    )
  }
)
