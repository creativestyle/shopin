import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildPort } from '@core/integration-kit/testing'
import { PinoLogger } from 'nestjs-pino'
import authModule from '../dist/commercetools-auth.module.js'

const authPort = authModule.default

/**
 * The BFF compiles the port's providers at start. A helper function among them (a re-export of the vendor core's
 * scope or predicate helpers) made Nest throw "metatype is not a constructor" and the BFF never started.
 */
describe('commercetools auth port', () => {
  it('registers only classes and provider objects as providers', () => {
    const helpers = [...authPort.providers, ...(authPort.shared ?? [])].filter(
      (p) =>
        typeof p === 'function' &&
        !/^class\s/.test(Function.prototype.toString.call(p))
    )
    assert.deepEqual(
      helpers.map((p) => p.name),
      []
    )
  })

  it('boots: the providers compile and the factory gives the auth port', async () => {
    // built as the BFF builds it: shared providers apart, the rest per request
    const auth = await buildPort(authPort, {
      storefrontUrl: 'https://shop.example.invalid',
      options: {
        projectKey: 'test-project',
        clientId: 'test-client',
        clientSecret: 'test-secret',
        apiUrl: 'https://api.example.invalid',
        authUrl: 'https://auth.example.invalid',
      },
      providers: [{ provide: PinoLogger, useValue: { setContext() {} } }],
    })
    const keys = Object.keys(auth)
    for (const name of ['signIn', 'signUp', 'signOut', 'refresh']) {
      assert.ok(keys.includes(name), `auth port lacks ${name}`)
    }
  })
})
