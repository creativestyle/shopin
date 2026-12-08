import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isConcurrentModificationError } from '../is-concurrent-modification-error'

const ctError = (statusCode: number, code?: string) => ({
  statusCode,
  body: { errors: code ? [{ code }] : [] },
})

describe('isConcurrentModificationError', () => {
  it('matches a 409 ConcurrentModification', () => {
    assert.equal(
      isConcurrentModificationError(ctError(409, 'ConcurrentModification')),
      true
    )
  })

  for (const [name, error] of [
    ['a 409 for a taken e-mail', ctError(409, 'DuplicateField')],
    ['a bare 409', ctError(409)],
    [
      'ConcurrentModification on another status',
      ctError(400, 'ConcurrentModification'),
    ],
    ['a network error', new Error('ECONNRESET')],
    ['null', null],
  ] as const) {
    it(`does not match ${name}`, () => {
      assert.equal(isConcurrentModificationError(error), false)
    })
  }
})
