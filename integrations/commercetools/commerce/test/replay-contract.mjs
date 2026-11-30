/**
 * Local only: the commerce contract suite replayed on a recording of a real commercetools project
 * (test/recorded/commerce-contract.json, made by `npm run record:contract`; git-ignored, never committed: it holds the
 * project's data). Run with `npm run replay:contract`. Every case that passed while recording runs again on its own
 * recording: the port asks for the same requests and must reach the same result, with no network (a request it did
 * not make while recording fails, naming it). Not a *.test.mjs file, so CI never looks for the recording.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import testing from '@core/integration-kit/testing'
import { contractCases, RECORDED, RECORDING } from './contract-run.mjs'

const { recordedFetch } = testing
if (!existsSync(RECORDING)) {
  console.error(
    'No recording: run `npm run record:contract` (needs the project in the repository .env) first.'
  )
  process.exit(1)
}
const recording = JSON.parse(readFileSync(RECORDING, 'utf8'))
// the mode it was recorded in (a recording without the field was made with customer linking on)
const OPTIONS = {
  ...RECORDED,
  clientId: 'recorded',
  clientSecret: 'recorded',
  linkCustomers: recording.linkCustomers ?? '1',
}
/**
 * The guest session the harness creates before a cart or wishlist (as the BFF does): a recording made before it did
 * has no answer for it, so the replay gives the same placeholder token the recorder writes. A recording that has it
 * answers it itself.
 */
const ANONYMOUS_TOKEN = {
  [`POST ${RECORDED.authUrl}/oauth/${RECORDED.projectKey}/anonymous/token`]: {
    body: {
      access_token: 'recorded-access_token',
      refresh_token: 'recorded-refresh_token',
      expires_in: 172800,
      token_type: 'Bearer',
    },
  },
}

describe('commercetools commerce port: the commerce contract (recorded responses)', () => {
  const cases = contractCases(OPTIONS, recording.data, recording.storeKeys)
  const passed = cases.filter(
    (c) => recording.cases[c.name]?.outcome === 'passed'
  )

  it('the recording covers the cart, customer and order cases', () => {
    const names = passed.map((c) => c.name).join('\n')
    for (const kind of ['cart', 'customer', 'order']) {
      assert.match(names, new RegExp(kind), `no recorded ${kind} case`)
    }
  })

  for (const c of passed) {
    it(c.name, async () => {
      const replay = recordedFetch({
        ...ANONYMOUS_TOKEN,
        ...recording.cases[c.name].responses,
      })
      const real = globalThis.fetch
      globalThis.fetch = replay
      try {
        await c.run()
      } finally {
        globalThis.fetch = real
      }
      assert.ok(replay.calls.length > 0, 'the case made no request')
    })
  }
})
