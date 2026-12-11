import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { ConfigService } from '@nestjs/config'
import { I18N_CONFIG } from '@config/constants'
import { ServerClientService } from '@integrations/commercetools-core'
import { CommercetoolsStores } from '../config/stores'
import { StoreConfigService } from '../services/store-config.service'
import { FAKE_ENV, fakeCommercetoolsFetch } from './support/fake-commercetools'
import {
  recordBackend,
  recordingFetch,
  replayBackend,
  replayFetch,
  writeRecording,
  type Exchange,
  type Recording,
} from './support/recording'

const SECRET = 'planted-client-secret'
const exchange = (response: unknown, body?: unknown): Exchange => ({
  method: 'GET',
  url: '/carts/cart-1',
  body,
  status: 200,
  response,
})
const recordingOf = (...exchanges: Exchange[]): Recording => ({
  storeKeys: '',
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
      'a refresh token',
      exchange({ refresh_token: 'r-1' }),
      '$.exchanges[0].response.refresh_token',
    ],
    [
      'a refresh token in camel case',
      exchange({ refreshToken: 'r-1' }),
      '$.exchanges[0].response.refreshToken',
    ],
    [
      'a client secret key',
      exchange({ client_secret: 's-1' }),
      '$.exchanges[0].response.client_secret',
    ],
    [
      'a compound token key',
      exchange({ bearerToken: 'b-1' }),
      '$.exchanges[0].response.bearerToken',
    ],
    [
      'a compound secret key',
      exchange({ clientSecretKey: 's-1' }),
      '$.exchanges[0].response.clientSecretKey',
    ],
    [
      'a secret key after a capital run',
      exchange({ APISecret: 's-1' }),
      '$.exchanges[0].response.APISecret',
    ],
    [
      'a plural token key',
      exchange({ tokens: 't-1' }),
      '$.exchanges[0].response.tokens',
    ],
    [
      'a plural compound secret key',
      exchange({ clientSecrets: 's-1' }),
      '$.exchanges[0].response.clientSecrets',
    ],
    [
      'an api key',
      exchange({ 'x-api-key': 'k-1' }),
      '$.exchanges[0].response.x-api-key',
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
      'an e-mail address in a path that ends in an image name',
      exchange({
        url: 'https://cdn.example.test/u/jane@example.com/avatar.png',
      }),
      '$.exchanges[0].response.url',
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
      'an url-encoded e-mail address in a query',
      {
        ...exchange({}),
        url: '/customers?where=email%3D%22jane%40example.com%22',
      },
      '$.exchanges[0].url',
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
    const unused = [...saved.exchanges]
    const missed: string[] = []
    const replay = replayFetch(unused, missed)
    const answer = await replay(
      'https://elsewhere.test/other-project/categories?limit=500'
    )
    assert.deepEqual(await answer.json(), { results: [{ id: 'cat-1' }] })
    assert.deepEqual(unused, [], 'a replayed call is used up')
    await assert.rejects(
      replay('https://elsewhere.test/project/categories?limit=1'),
      /not in the recording: GET \/categories\?limit=1/
    )
    assert.deepEqual(missed, ['GET /categories?limit=1'])
  })
})

describe('the recorder keeps only what the contract reads', () => {
  const real: typeof fetch = async () =>
    Response.json({
      results: [
        {
          id: 'cat-1',
          createdBy: { clientId: 'other-client', user: { id: 'staff-1' } },
          lastModifiedBy: { externalUserId: 'staff-2' },
        },
      ],
    })

  it('refuses a call outside the catalog reads, so a customer or cart is never recorded', async () => {
    const record = recordingFetch(real, [])

    await assert.rejects(
      record('https://api.example.test/project/carts/cart-1'),
      /not recorded: GET \/carts\/cart-1/
    )
  })

  it('refuses a write to a read path, so the store or the project is never changed', async () => {
    const record = recordingFetch(real, [])

    for (const method of ['POST', 'DELETE']) {
      for (const path of ['/stores/key=us-store', '']) {
        await assert.rejects(
          record(`https://api.example.test/project${path}`, { method }),
          new RegExp(`not recorded: ${method} ${path} is not`)
        )
      }
    }
  })

  it('records the store-config reads: the store and the project', async () => {
    const recorded: Exchange[] = []
    const record = recordingFetch(real, recorded)

    await record('https://api.example.test/project/stores/key=us-store')
    await record('https://api.example.test/project')

    assert.deepEqual(
      recorded.map(({ url }) => url),
      ['/stores/key=us-store', '']
    )
  })

  it("records the store assortment reads: the in-store product check and the store's selection assignments", async () => {
    const recorded: Exchange[] = []
    const record = recordingFetch(async () => new Response(null), recorded)

    await record(
      'https://api.example.test/project/in-store/key=us-store/product-projections/product-1',
      { method: 'HEAD' }
    )
    await record(
      'https://api.example.test/project/in-store/key=us-store/product-selection-assignments?where=x'
    )

    assert.deepEqual(
      recorded.map(({ method, url }) => `${method} ${url}`),
      [
        'HEAD /in-store/key=us-store/product-projections/product-1',
        'GET /in-store/key=us-store/product-selection-assignments?where=x',
      ]
    )
  })

  it('refuses the other in-store calls, so a store cart or customer is never recorded', async () => {
    const record = recordingFetch(async () => new Response(null), [])

    for (const [method, path] of [
      ['GET', '/in-store/key=us-store/carts/cart-1'],
      ['POST', '/in-store/key=us-store/carts'],
      ['GET', '/in-store/key=us-store/product-projections/product-1'],
      ['HEAD', '/in-store/key=us-store/carts/cart-1'],
    ] as const) {
      await assert.rejects(
        record(`https://api.example.test/project${path}`, { method }),
        new RegExp(`not recorded: ${method} ${path} is not`)
      )
    }
  })

  it("records a store's product tailoring read, never a write to it or another in-store call", async () => {
    const recorded: Exchange[] = []
    const record = recordingFetch(real, recorded)
    const tailoring = '/in-store/key=us-store/product-tailoring'

    await record(`https://api.example.test/project${tailoring}?limit=1`)
    await assert.rejects(
      record(`https://api.example.test/project${tailoring}`, {
        method: 'POST',
      }),
      /not recorded: POST/
    )
    await assert.rejects(
      record('https://api.example.test/project/in-store/key=us-store/carts'),
      /not recorded: GET/
    )

    assert.deepEqual(
      recorded.map(({ url }) => url),
      [`${tailoring}?limit=1`]
    )
  })

  it('leaves out who created or changed a resource', async () => {
    const recorded: Exchange[] = []

    await recordingFetch(
      real,
      recorded
    )('https://api.example.test/project/categories?limit=500')

    assert.deepEqual(recorded[0]?.response, { results: [{ id: 'cat-1' }] })
  })

  it('records a key that only contains a credential word, and an image name with an @', () => {
    const file = target()
    const harmless = exchange({
      searchKeywords: { en: [{ suggestTokenizer: { type: 'whitespace' } }] },
      images: [{ url: 'https://cdn.example.test/shirt@2x.png' }],
    })

    writeRecording(file, recordingOf(harmless), [SECRET])

    const saved = JSON.parse(readFileSync(file, 'utf8')) as Recording
    assert.deepEqual(saved.exchanges[0]?.response, harmless.response)
  })

  it('keeps the last recording byte for byte when the contract run failed', () => {
    const file = target()
    writeFileSync(file, 'the last good recording')

    assert.throws(
      () => writeRecording(file, recordingOf(), [SECRET], 1),
      /The contract run failed \(exit code 1\): the last recording is kept/
    )
    assert.equal(readFileSync(file, 'utf8'), 'the last good recording')
    assert.deepEqual(readdirSync(dirname(file)), ['contract.json'])
  })

  it('replays a recorded empty body with its status', async () => {
    const recorded: Exchange[] = []
    const real: typeof fetch = async () => new Response(null, { status: 204 })
    await recordingFetch(
      real,
      recorded
    )('https://api.example.test/project/categories?limit=500')

    const answer = await replayFetch(recorded)(
      'https://api.example.test/project/categories?limit=500'
    )

    assert.equal(answer.status, 204)
    assert.equal(await answer.text(), '')
  })

  it('writes the recording readable by its owner only, also over an earlier one', () => {
    const file = target()
    writeFileSync(file, 'an earlier recording', { mode: 0o644 })

    writeRecording(file, recordingOf(), [SECRET])

    assert.equal(statSync(file).mode & 0o777, 0o600)
  })
})

it('replays a recorded run under its store keys, so the store config reads the recorded store', async () => {
  const storeKeys = I18N_CONFIG.supportedLocales
    .map((locale) => `${locale}:my-store`)
    .join(',')
  const file = target()
  const storeConfig = (env: Record<string, string | undefined>) => {
    const config = {
      get: (key: string) => env[key],
      getOrThrow: (key: string) => env[key],
    } as ConfigService
    const language = { getCurrentLanguage: () => 'en-US' as const }
    const server = new ServerClientService(config)
    const stores = new CommercetoolsStores({}, config, server)
    return new StoreConfigService(server, stores, language).getStoreConfig()
  }
  const realFetch = globalThis.fetch
  try {
    const recordEnv = { ...FAKE_ENV, COMMERCETOOLS_STORE_KEYS: storeKeys }
    const record = recordBackend(file, recordEnv, fakeCommercetoolsFetch)
    globalThis.fetch = record.fetch
    await storeConfig(recordEnv)
    record.save(0)

    const replay = replayBackend(file, FAKE_ENV)
    globalThis.fetch = replay.fetch
    const { shippingCountries } = await storeConfig(replay.env)
    assert.deepEqual(shippingCountries, ['US'], 'the recorded store is read')
    assert.deepEqual(replay.unused, [])
  } finally {
    globalThis.fetch = realFetch
  }
})
