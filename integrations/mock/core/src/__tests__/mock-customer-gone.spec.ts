import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { describe, it } from 'node:test'
import { UnauthorizedException } from '@nestjs/common'
import {
  MockSessionService,
  deleteCustomer,
  endCustomerSessions,
  getCustomer,
  getSessionId,
  openSession,
  refreshSession,
  saveCustomer,
} from '..'

function customer() {
  const id = `mock-customer-${randomUUID()}`
  saveCustomer({
    id,
    email: `${id}@example.com`,
    version: 1,
    passwordHash: '',
    isEmailVerified: true,
    addresses: [],
  })
  return id
}

/** The session service as a request with this access token sees it, or with an outside sign-in's linked customer. */
const sessionWith = (accessToken?: string, linkedCustomerId?: string) =>
  new MockSessionService(
    { getAccessToken: async () => accessToken } as never,
    {
      getOwner: async () =>
        linkedCustomerId ? { customerId: linkedCustomerId } : undefined,
    } as never
  )

describe('requireCustomer', () => {
  for (const [how, remove] of [
    ['deleted', (id: string) => deleteCustomer(id)],
    [
      'blocked',
      (id: string) => saveCustomer({ ...getCustomer(id)!, blocked: true }),
    ],
  ] as const) {
    it(`answers CustomerGoneError for a ${how} customer, signed in by the mock or linked`, async () => {
      const id = customer()
      const { tokens } = openSession(id)
      remove(id)

      for (const session of [
        sessionWith(tokens.accessToken),
        sessionWith(undefined, id),
      ]) {
        await assert.rejects(session.requireCustomer(), {
          name: 'CustomerGoneError',
        })
      }
    })
  }

  it('answers an id the store does not know (lost with the BFF memory) as no customer session, not as gone', async () => {
    const lost = `mock-customer-${randomUUID()}`
    const { tokens } = openSession(lost)

    for (const session of [
      sessionWith(tokens.accessToken),
      sessionWith(undefined, lost),
    ]) {
      await assert.rejects(session.requireCustomer(), UnauthorizedException)
    }
  })

  it('answers the customer the session names, and no customer session without one', async () => {
    const id = customer()
    const { tokens } = openSession(id)

    assert.equal(
      (await sessionWith(tokens.accessToken).requireCustomer()).id,
      id
    )
    await assert.rejects(sessionWith().requireCustomer(), UnauthorizedException)
  })
})

describe('endCustomerSessions', () => {
  it("ends every session of the tokens' customer, and no other customer's", () => {
    const id = customer()
    const first = openSession(id).tokens
    const second = openSession(id).tokens
    const other = openSession(customer()).tokens

    endCustomerSessions(first.accessToken, first.refreshToken)

    for (const tokens of [first, second]) {
      assert.equal(getSessionId(tokens.accessToken), undefined)
      assert.equal(refreshSession(tokens.refreshToken), undefined)
    }
    assert.ok(getSessionId(other.accessToken))
  })

  it('finds the customer by the refresh token alone', () => {
    const id = customer()
    const first = openSession(id).tokens
    const second = openSession(id).tokens

    endCustomerSessions(undefined, first.refreshToken)

    assert.equal(getSessionId(second.accessToken), undefined)
  })
})
