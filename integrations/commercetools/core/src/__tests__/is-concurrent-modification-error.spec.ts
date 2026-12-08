import { isConcurrentModificationError } from '../is-concurrent-modification-error'

const ctError = (statusCode: number, code?: string) => ({
  statusCode,
  body: { errors: code ? [{ code }] : [] },
})

describe('isConcurrentModificationError', () => {
  it('matches a 409 ConcurrentModification', () => {
    expect(
      isConcurrentModificationError(ctError(409, 'ConcurrentModification'))
    ).toBe(true)
  })

  it.each([
    ['a 409 for a taken e-mail', ctError(409, 'DuplicateField')],
    ['a bare 409', ctError(409)],
    [
      'ConcurrentModification on another status',
      ctError(400, 'ConcurrentModification'),
    ],
    ['a network error', new Error('ECONNRESET')],
    ['null', null],
  ])('does not match %s', (_, error) => {
    expect(isConcurrentModificationError(error)).toBe(false)
  })
})
