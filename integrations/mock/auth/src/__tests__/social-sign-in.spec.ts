import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import type { Identity, SignInResult } from '@core/contracts/auth/identity'
import type { SocialSignInService } from '@core/contracts/core/data-source-interfaces'
import { socialSignInContract } from '@core/integration-kit/testing'
import {
  MOCK_AUTH_TEST_PROVIDER,
  MockAuthModule,
  MockSocialSignInService,
  TEST_PROVIDER,
  answerConsent,
} from '..'
import {
  MockSessionService,
  getSessionCustomerId,
  getSessionId,
  onSignIn,
  openSession,
} from '@integrations/mock-core'

const REDIRECT_URI = 'https://shop.example/sign-in/social/test-provider'
const offered = { get: (): string | undefined => 'true' }

function createService(config = offered, accessToken?: string) {
  return new MockSocialSignInService(
    config as never,
    new MockSessionService({ getAccessToken: async () => accessToken } as never)
  )
}

let counter = 0
const uniqueEmail = () => `mock-social-${Date.now()}-${counter++}@example.com`

/** The query the test provider sends the shopper back with, for a consent on its page at `url`. */
function consentAt(url: string, choice: Parameters<typeof answerConsent>[1]) {
  const state = new URL(url, 'https://bff.example/bff/').searchParams.get(
    'state'
  )
  const back = state ? answerConsent(state, choice) : undefined
  assert.ok(back, `no sign-in waits at ${url}`)
  return Object.fromEntries(new URL(back).searchParams)
}

/** The contract target: one account per answer, as the contract asks. */
function contractTarget(socialSignInService: SocialSignInService) {
  const emails = { true: uniqueEmail(), false: uniqueEmail() }
  return {
    services: { socialSignInService } as never,
    consent: async (
      url: string,
      { emailVerified }: { emailVerified: boolean }
    ) => {
      const email = emails[`${emailVerified}`]
      return { email, params: consentAt(url, { email, emailVerified }) }
    },
  }
}

async function signIn(
  service: MockSocialSignInService,
  choice: Parameters<typeof answerConsent>[1],
  link: (identity: Identity) => Promise<string> = async () => 'customer-1'
) {
  const state = `state-${counter++}`
  const { url } = await service.start({
    provider: TEST_PROVIDER.id,
    redirectUri: REDIRECT_URI,
    state,
  })
  return service.complete(
    {
      provider: TEST_PROVIDER.id,
      redirectUri: REDIRECT_URI,
      params: consentAt(url, choice),
    },
    link
  )
}

describe('the test provider', () => {
  it('holds the social sign-in contract', async () => {
    assert.deepEqual(
      await socialSignInContract(contractTarget(createService())),
      []
    )
  })

  it('is not offered without MOCK_AUTH_TEST_PROVIDER=true, and starts no sign-in', async () => {
    for (const value of [undefined, '', '1', 'TRUE']) {
      const service = createService({ get: () => value })
      assert.deepEqual(service.providers, [])
      await assert.rejects(
        service.start({
          provider: TEST_PROVIDER.id,
          redirectUri: REDIRECT_URI,
          state: 's',
        }),
        { status: 404 }
      )
    }
  })

  it('reports the e-mail address as verified only when the consent says so', async () => {
    const email = uniqueEmail()
    const verified = await signIn(createService(), {
      email,
      emailVerified: true,
    })
    const unverified = await signIn(createService(), {
      email: email.toUpperCase(),
      emailVerified: false,
    })

    assert.equal(verified.identity.emailVerified, true)
    assert.equal(unverified.identity.emailVerified, false)
    assert.equal(unverified.identity.subject, verified.identity.subject)
    assert.equal(verified.identity.provider, TEST_PROVIDER.id)
  })

  it('signs in the customer the shop links and hands it over, the guest session ended with its carts moved', async () => {
    const guest = openSession()
    const moved: [string, string][] = []
    onSignIn((from, to) => moved.push([from, to]))
    const linked: Identity[] = []

    const result = await signIn(
      createService(offered, guest.tokens.accessToken),
      { email: uniqueEmail(), emailVerified: true },
      async (identity) => {
        linked.push(identity)
        return 'linked-customer'
      }
    )

    assert.deepEqual(linked, [result.identity])
    assert.deepEqual(result.handover, { customerId: 'linked-customer' })
    assert.equal(
      getSessionCustomerId(getSessionId(result.accessToken)),
      'linked-customer'
    )
    assert.deepEqual(moved.at(-1), [guest.sessionId, 'linked-customer'])
    assert.equal(getSessionId(guest.tokens.accessToken), undefined)
  })

  it('opens no session when the shop refuses to link the identity', async () => {
    const refusal = Object.assign(new Error('refused'), { status: 409 })
    await assert.rejects(
      signIn(
        createService(),
        { email: uniqueEmail(), emailVerified: false },
        async () => {
          throw refusal
        }
      ),
      refusal
    )
  })

  it('refuses a cancelled consent, and a code for another redirect URI', async () => {
    const service = createService()
    const cancelled = await service.start({
      provider: TEST_PROVIDER.id,
      redirectUri: REDIRECT_URI,
      state: 'cancelled',
    })
    const params = consentAt(cancelled.url, 'cancelled')
    assert.equal(params.error, 'access_denied')
    await assert.rejects(
      service.complete(
        { provider: TEST_PROVIDER.id, redirectUri: REDIRECT_URI, params },
        async () => 'c'
      ),
      { status: 401 }
    )

    const other = await service.start({
      provider: TEST_PROVIDER.id,
      redirectUri: REDIRECT_URI,
      state: 'other',
    })
    await assert.rejects(
      service.complete(
        {
          provider: TEST_PROVIDER.id,
          redirectUri: 'https://evil.example/callback',
          params: consentAt(other.url, {
            email: uniqueEmail(),
            emailVerified: true,
          }),
        },
        async () => 'c'
      ),
      { status: 401 }
    )
  })

  it('fails the contract when it reports an unverified address as verified', async () => {
    const service = createService()
    const lying: SocialSignInService = {
      providers: service.providers,
      start: (request) => service.start(request),
      complete: async (request, link) => {
        const result = await service.complete(request, link)
        return {
          ...result,
          identity: { ...result.identity, emailVerified: true },
        }
      },
    }

    assert.deepEqual(await socialSignInContract(contractTarget(lying)), [
      'complete (test-provider, unverified) threw: reports an unverified e-mail address as verified',
    ])
  })

  it('fails the contract when one answer signs in twice', async () => {
    const service = createService()
    const answered = new Map<string, SignInResult>()
    const replayable: SocialSignInService = {
      providers: service.providers,
      start: (request) => service.start(request),
      // as if the provider kept its codes after their first use
      complete: async (request, link) => {
        const code = request.params.code ?? ''
        const result =
          answered.get(code) ?? (await service.complete(request, link))
        answered.set(code, result)
        return result
      },
    }

    const problems = await socialSignInContract(contractTarget(replayable))
    assert.ok(problems.length > 0)
    assert.ok(
      problems.every((p) => p.endsWith('signs in twice with one answer')),
      problems.join('\n')
    )
  })
})

describe('the consent page, as Nest wires MockAuthModule', () => {
  let app: INestApplication | undefined
  afterEach(async () => {
    delete process.env[MOCK_AUTH_TEST_PROVIDER]
    await app?.close()
  })

  async function serve(value?: string) {
    if (value === undefined) {
      delete process.env[MOCK_AUTH_TEST_PROVIDER]
    } else {
      process.env[MOCK_AUTH_TEST_PROVIDER] = value
    }
    const module = Test.createTestingModule({ imports: [MockAuthModule] })
    app = (await module.compile()).createNestApplication({ logger: false })
    await app.listen(0)
    const base = `${await app.getUrl()}/mock-auth/social`
    return (path: string) => fetch(`${base}/${path}`, { redirect: 'manual' })
  }

  async function waiting(state: string) {
    await createService().start({
      provider: TEST_PROVIDER.id,
      redirectUri: REDIRECT_URI,
      state,
    })
  }

  it('asks for the e-mail address and whether it is verified, for a sign-in that waits', async () => {
    await waiting('page-1')
    const res = await (await serve('true'))('consent?state=page-1')

    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') ?? '', /^text\/html/)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const html = await res.text()
    assert.match(html, /<html lang="en">/)
    assert.match(html, /<label for="email">/)
    assert.match(html, /<input id="verified" name="verified" type="checkbox"/)
    assert.match(html, /name="state" value="page-1"/)
  })

  it('sends the shopper back with a code, or with access_denied when they cancel', async () => {
    await waiting('page-2')
    await waiting('page-3')
    const get = await serve('true')

    const granted = await get(
      `authorize?state=page-2&email=${encodeURIComponent(uniqueEmail())}&verified=true`
    )
    const back = new URL(granted.headers.get('location') ?? '')
    assert.equal(granted.status, 302)
    assert.equal(`${back.origin}${back.pathname}`, REDIRECT_URI)
    assert.equal(back.searchParams.get('state'), 'page-2')
    assert.ok(back.searchParams.get('code'))

    const cancelled = new URL(
      (await get('authorize?state=page-3&cancel=true')).headers.get(
        'location'
      ) ?? ''
    )
    assert.equal(cancelled.searchParams.get('error'), 'access_denied')
    assert.equal(cancelled.searchParams.get('code'), null)
  })

  it('refuses a state no sign-in waits with, and one already answered', async () => {
    await waiting('page-4')
    const get = await serve('true')
    const email = encodeURIComponent(uniqueEmail())

    assert.equal((await get('consent?state=nobody')).status, 400)
    assert.equal(
      (await get(`authorize?state=page-4&email=${email}`)).status,
      302
    )
    assert.equal(
      (await get(`authorize?state=page-4&email=${email}`)).status,
      400
    )
  })

  for (const [name, value] of [
    ['unset', undefined],
    ['empty', ''],
    ['TRUE', 'TRUE'],
  ]) {
    it(`answers a bare 404 when MOCK_AUTH_TEST_PROVIDER is ${name}`, async () => {
      await waiting('page-off')
      const get = await serve(value)

      for (const path of [
        'consent?state=page-off',
        'authorize?state=page-off&email=a%40b.c',
      ]) {
        const res = await get(path)
        assert.equal(res.status, 404)
        assert.deepEqual(await res.json(), {
          statusCode: 404,
          message: 'Not Found',
        })
      }
    })
  }
})
