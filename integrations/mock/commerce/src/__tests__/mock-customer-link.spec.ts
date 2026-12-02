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

    await expect(link.findByExternalId(externalId)).resolves.toEqual({ id })
    await expect(link.findByEmail(who.email)).resolves.toEqual({
      id,
      emailVerified: true,
    })
    expect(findCustomerByEmail(who.email)).toMatchObject({
      firstName: 'Ada',
      isEmailVerified: true,
    })
  })

  it('gives a linked customer no password to sign in with', async () => {
    const who = identity()
    await link.create(who, `standin|${who.subject}`)

    const customer = findCustomerByEmail(who.email)!
    await expect(verifyPassword(customer.passwordHash, '')).resolves.toBe(false)
  })

  it("keeps one external id per customer, as commercetools does: a second provider's link replaces the first", async () => {
    const who = identity()
    const { id } = await link.create(who, 'other|1')

    await link.attachExternalId(id, `standin|${who.subject}`)

    await expect(
      link.findByExternalId(`standin|${who.subject}`)
    ).resolves.toEqual({ id })
    await expect(link.findByExternalId('other|1')).resolves.toBeNull()
    expect(findCustomerByEmail(who.email)?.externalId).toBe(
      `standin|${who.subject}`
    )
  })

  it('finds by email with whether that customer verified it', async () => {
    const who = { ...identity(), emailVerified: false }
    const { id } = await link.create(who, `standin|${who.subject}`)

    await expect(link.findByEmail(who.email)).resolves.toEqual({
      id,
      emailVerified: false,
    })
  })

  it('finds nobody for an unknown external id or email', async () => {
    await expect(link.findByExternalId('standin|nobody')).resolves.toBeNull()
    await expect(link.findByEmail('nobody@example.com')).resolves.toBeNull()
  })
})
