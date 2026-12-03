import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  recordingFetch,
  replayFetch,
  writeRecording,
  type Exchange,
  type Recording,
} from './support/recording'

const SECRET = 'planted-client-secret'
const fixture = { productSlug: 'shirt-1', collectionSlug: 'shirts' }
const exchange = (response: unknown, body?: unknown): Exchange => ({
  method: 'GET',
  url: '/carts/cart-1',
  body,
  status: 200,
  response,
})
const recordingOf = (...exchanges: Exchange[]): Recording => ({
  fixture,
  exchanges,
})
const target = () =>
  join(mkdtempSync(join(tmpdir(), 'recording-')), 'contract.json')

describe('a recording that holds credentials or personal data is refused', () => {
  const planted: [string, Exchange, string][] = [
    [
      'the client secret',
      exchange({ note: `x ${SECRET} x` }),
      '$.exchanges[0].response.note',
    ],
    [
      'an access token',
      exchange({ access_token: 'eyJabc' }),
      '$.exchanges[0].response.access_token',
    ],
    [
      'an authorization header',
      exchange({ headers: { Authorization: 'Bearer abc' } }),
      '$.exchanges[0].response.headers.Authorization',
    ],
    [
      'an e-mail address in any text',
      exchange({ description: 'mail jane@example.com' }),
      '$.exchanges[0].response.description',
    ],
    [
      'a shopper address',
      exchange({ shippingAddress: { streetName: 'Main St' } }),
      '$.exchanges[0].response.shippingAddress.streetName',
    ],
    [
      'a name',
      exchange({ firstName: 'Jane' }),
      '$.exchanges[0].response.firstName',
    ],
    [
      'a cart anonymous id',
      exchange({ anonymousId: 'a-1' }),
      '$.exchanges[0].response.anonymousId',
    ],
    [
      'a cart customer id',
      exchange({ customerId: 'c-1' }),
      '$.exchanges[0].response.customerId',
    ],
    [
      'a customer e-mail key',
      exchange({ customerEmail: 'someone' }),
      '$.exchanges[0].response.customerEmail',
    ],
    [
      'personal data the request sent',
      exchange({}, { email: 'x' }),
      '$.exchanges[0].body.email',
    ],
  ]
  for (const [what, planted_, path] of planted) {
    it(`refuses ${what} and writes nothing`, () => {
      const file = target()

      assert.throws(
        () => writeRecording(file, recordingOf(planted_), [SECRET]),
        (error: Error) => error.message.includes(path)
      )
      assert.equal(existsSync(file), false)
    })
  }
})

describe('a clean recording', () => {
  it('is written and replays what was recorded', async () => {
    const recorded: Exchange[] = []
    const real: typeof fetch = async () =>
      Response.json({ results: [{ id: 'cat-1' }] })
    const record = recordingFetch(real, recorded)
    await record('https://auth.example.test/oauth/token', { method: 'POST' })
    await record('https://api.example.test/project/categories?limit=500')
    const file = target()

    writeRecording(file, recordingOf(...recorded), [SECRET])

    const saved = JSON.parse(readFileSync(file, 'utf8')) as Recording
    assert.deepEqual(
      saved.exchanges.map((e) => e.url),
      ['/categories?limit=500'],
      'the token exchange is not recorded'
    )
    const replay = replayFetch(saved.exchanges)
    const answer = await replay(
      'https://elsewhere.test/other-project/categories?limit=500'
    )
    assert.deepEqual(await answer.json(), { results: [{ id: 'cat-1' }] })
    await assert.rejects(
      replay('https://elsewhere.test/project/categories?limit=1'),
      /not in the recording: GET \/categories\?limit=1/
    )
  })
})
