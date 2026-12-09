import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CustomerLinkService } from '..'
import { findCustomerByEmail, verifyPassword } from '@integrations/mock-core'

const link = new CustomerLinkService()
let counter = 0
const identity = () => ({
  provider: 'standin',
  subject: `sub-${Date.now()}-${counter++}`,
  email: `link-${Date.now()}-${counter++}@example.com`,
  emailVerified: true,
  firstName: 'Ada',
  lastName: 'Lovelace',
})

describe('mock customer link', () => {
  it('creates a customer for an identity, found again by its external id and email', async () => {
    const who = identity()
    const externalId = `standin|${who.subject}`

    const { id } = await link.create(who, externalId)

    assert.deepEqual(await link.findByExternalId(externalId), { id })
    assert.deepEqual(await link.findByEmail(who.email), {
      id,
      emailVerified: true,
    })
    assert.partialDeepStrictEqual(findCustomerByEmail(who.email), {
      firstName: 'Ada',
      isEmailVerified: true,
    })
  })

  it('gives a linked customer no password to sign in with', async () => {
    const who = identity()
    await link.create(who, `standin|${who.subject}`)

    const customer = findCustomerByEmail(who.email)!
    assert.equal(await verifyPassword(customer.passwordHash, ''), false)
  })

  it("keeps one external id per customer, as commercetools does: a second provider's link replaces the first", async () => {
    const who = identity()
    const { id } = await link.create(who, 'other|1')

    await link.attachExternalId(id, `standin|${who.subject}`)

    assert.deepEqual(await link.findByExternalId(`standin|${who.subject}`), {
      id,
    })
    assert.equal(await link.findByExternalId('other|1'), null)
    assert.equal(
      findCustomerByEmail(who.email)?.externalId,
      `standin|${who.subject}`
    )
  })

  it('finds by email with whether that customer verified it', async () => {
    const who = { ...identity(), emailVerified: false }
    const { id } = await link.create(who, `standin|${who.subject}`)

    assert.deepEqual(await link.findByEmail(who.email), {
      id,
      emailVerified: false,
    })
  })

  it('finds nobody for an unknown external id or email', async () => {
    assert.equal(await link.findByExternalId('standin|nobody'), null)
    assert.equal(await link.findByEmail('nobody@example.com'), null)
  })
})
