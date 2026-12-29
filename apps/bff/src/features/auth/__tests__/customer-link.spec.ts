import { createHash } from 'crypto'
import type { Category } from '@core/integration-kit'
import type { Identity, SignInResult } from '@core/contracts/auth/identity'
import { DataSourceFactory } from '../../../data-source/data-source.factory'
import {
  resolveIntegrations,
  selectionFor,
  type InstalledIntegration,
} from '../../../shop/shop'
import { CustomerLinkService } from '../customer-link.service'

function stubPackage(
  id: string,
  category: Category,
  requires?: Partial<Record<Category, string>>
): InstalledIntegration {
  return {
    id,
    integration: {
      descriptor: {
        category,
        name: id,
        description: id,
        env: [],
        options: {},
        requires,
      },
      module: class {},
      port: `${id}-${category}`,
    },
  }
}

function createLink(auth: InstalledIntegration) {
  const customerLinkService = {
    findByExternalId: jest.fn(async (): Promise<{ id: string } | null> => null),
    findByEmail: jest.fn(
      async (): Promise<{ id: string; emailVerified: boolean } | null> => null
    ),
    create: jest.fn(async () => ({ id: 'created' })),
    attachExternalId: jest.fn(async () => undefined),
  }
  const commerce = stubPackage('mock', 'commerce')
  const integrations = resolveIntegrations(
    { demo: false, commerce: 'mock', auth: auth.id },
    [commerce, auth]
  )
  const factory = new DataSourceFactory(
    integrations,
    new Map<InstalledIntegration, unknown>([
      [commerce, { getServices: () => ({ customerLinkService }) }],
      [auth, { getAuthServices: () => ({}) }],
    ]),
    selectionFor(integrations, undefined)
  )
  return {
    link: new CustomerLinkService(factory),
    customerLinkService,
  }
}

const identity: Identity = {
  provider: 'standin',
  subject: 'sub-1',
  email: 'ada@example.com',
  emailVerified: true,
  firstName: 'Ada',
  lastName: 'Lovelace',
}
const signIn = (overrides: Partial<SignInResult> = {}): SignInResult => ({
  success: true,
  identity,
  ...overrides,
})

// The mock's own sign-in requires the mock commerce; the stand-in provider requires nothing
const platformAuth = stubPackage('mock', 'auth', { commerce: 'mock' })
const outsideAuth = stubPackage('standin', 'auth')

describe('commerce session handover', () => {
  it("is accepted from the platform's own sign-in, without linking", async () => {
    const { link, customerLinkService } = createLink(platformAuth)

    await expect(
      link.customerFor(signIn({ handover: { customerId: 'platform-1' } }))
    ).resolves.toBe('platform-1')
    expect(customerLinkService.findByExternalId).not.toHaveBeenCalled()
  })

  it('is ignored from any other sign-in, which is linked by its identity instead', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)

    await expect(
      link.customerFor(signIn({ handover: { customerId: 'forged' } }))
    ).resolves.toBe('created')
    expect(customerLinkService.findByExternalId).toHaveBeenCalledWith(
      'standin|sub-1'
    )
  })
})

describe('customer linking for an outside identity provider', () => {
  it('finds the customer by external id first', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)
    customerLinkService.findByExternalId.mockResolvedValue({ id: 'by-ext' })

    await expect(link.customerFor(signIn())).resolves.toBe('by-ext')
    expect(customerLinkService.findByEmail).not.toHaveBeenCalled()
    expect(customerLinkService.create).not.toHaveBeenCalled()
  })

  it('else links the customer with the verified email, and records the external id', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)
    customerLinkService.findByEmail.mockResolvedValue({
      id: 'by-email',
      emailVerified: true,
    })

    await expect(link.customerFor(signIn())).resolves.toBe('by-email')
    expect(customerLinkService.findByEmail).toHaveBeenCalledWith(
      'ada@example.com'
    )
    expect(customerLinkService.attachExternalId).toHaveBeenCalledWith(
      'by-email',
      'standin|sub-1'
    )
    expect(customerLinkService.create).not.toHaveBeenCalled()
  })

  it("refuses to link a customer whose own e-mail is unverified: the provider's verified address is not proof of that account", async () => {
    const { link, customerLinkService } = createLink(outsideAuth)
    customerLinkService.findByEmail.mockResolvedValue({
      id: 'by-email',
      emailVerified: false,
    })

    await expect(link.customerFor(signIn())).rejects.toMatchObject({
      status: 403,
    })
    expect(customerLinkService.attachExternalId).not.toHaveBeenCalled()
    expect(customerLinkService.create).not.toHaveBeenCalled()
  })

  it('else creates the customer from the identity', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)

    await expect(link.customerFor(signIn())).resolves.toBe('created')
    expect(customerLinkService.create).toHaveBeenCalledWith(
      identity,
      'standin|sub-1'
    )
  })

  it('two first sign-ins at once: the one whose create fails takes the customer the other created', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)
    customerLinkService.findByExternalId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'created-by-the-other' })
    customerLinkService.create.mockRejectedValueOnce(
      new Error('DuplicateField: externalId')
    )

    await expect(link.customerFor(signIn())).resolves.toBe(
      'created-by-the-other'
    )
  })

  it('a failed create with no customer to find afterwards is still a failure', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)
    const failure = new Error('commerce unavailable')
    customerLinkService.create.mockRejectedValueOnce(failure)

    await expect(link.customerFor(signIn())).rejects.toBe(failure)
  })

  it('refuses an unverified email before looking anything up', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)

    await expect(
      link.customerFor(
        signIn({ identity: { ...identity, emailVerified: false } })
      )
    ).rejects.toMatchObject({ status: 403 })
    expect(customerLinkService.findByExternalId).not.toHaveBeenCalled()
    expect(customerLinkService.findByEmail).not.toHaveBeenCalled()
    expect(customerLinkService.create).not.toHaveBeenCalled()
  })
})

describe('customer linking for a social provider', () => {
  const unverified = signIn({ identity: { ...identity, emailVerified: false } })

  it('links the customer with the e-mail address only when the provider verified it', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)
    customerLinkService.findByEmail.mockResolvedValue({
      id: 'by-email',
      emailVerified: true,
    })

    await expect(link.customerFor(signIn(), true)).resolves.toBe('by-email')
    expect(customerLinkService.attachExternalId).toHaveBeenCalledWith(
      'by-email',
      'standin|sub-1'
    )
  })

  it('creates a new customer for an unverified e-mail address no customer has, with a stand-in address of its external id', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)

    await expect(link.customerFor(unverified, true)).resolves.toBe('created')
    const standIn = `${createHash('sha256').update('standin|sub-1').digest('hex').slice(0, 40)}@unverified.invalid`
    expect(customerLinkService.create).toHaveBeenCalledWith(
      { ...identity, email: standIn, emailVerified: false },
      'standin|sub-1'
    )
  })

  it('keeps a verified address on the customer it creates', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)

    await link.customerFor(signIn(), true)
    expect(customerLinkService.create).toHaveBeenCalledWith(
      identity,
      'standin|sub-1'
    )
  })

  it('two first unverified sign-ins at once: the one whose create collides on the stand-in takes the customer the other created', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)
    customerLinkService.findByExternalId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'created-by-the-other' })
    customerLinkService.create.mockRejectedValueOnce(
      new Error('DuplicateField: email')
    )

    await expect(link.customerFor(unverified, true)).resolves.toBe(
      'created-by-the-other'
    )
  })

  it('refuses an unverified e-mail address a customer has with 409: never linked, and no second customer for it', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)
    customerLinkService.findByEmail.mockResolvedValue({
      id: 'by-email',
      emailVerified: true,
    })

    await expect(link.customerFor(unverified, true)).rejects.toMatchObject({
      status: 409,
    })
    expect(customerLinkService.attachExternalId).not.toHaveBeenCalled()
    expect(customerLinkService.create).not.toHaveBeenCalled()
  })

  it('refuses with 409 to link a customer who never verified the address, verified by the provider or not', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)
    customerLinkService.findByEmail.mockResolvedValue({
      id: 'by-email',
      emailVerified: false,
    })

    await expect(link.customerFor(signIn(), true)).rejects.toMatchObject({
      status: 409,
    })
    await expect(link.customerFor(unverified, true)).rejects.toMatchObject({
      status: 409,
    })
    expect(customerLinkService.attachExternalId).not.toHaveBeenCalled()
    expect(customerLinkService.create).not.toHaveBeenCalled()
  })

  it('finds the customer its subject is linked to, whatever the provider says of the address now', async () => {
    const { link, customerLinkService } = createLink(outsideAuth)
    customerLinkService.findByExternalId.mockResolvedValue({ id: 'by-ext' })

    await expect(link.customerFor(unverified, true)).resolves.toBe('by-ext')
    expect(customerLinkService.findByEmail).not.toHaveBeenCalled()
  })

  it("on the platform's own sign-in links the same way when asked, before the platform hands its customer over", async () => {
    const { link, customerLinkService } = createLink(platformAuth)

    await expect(link.customerFor(unverified, true)).resolves.toBe('created')
    expect(customerLinkService.findByExternalId).toHaveBeenCalledWith(
      'standin|sub-1'
    )
  })
})
