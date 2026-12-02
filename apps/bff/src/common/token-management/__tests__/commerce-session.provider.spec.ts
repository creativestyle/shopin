import { CommerceSessionProvider } from '../commerce-session.provider'

function provider(
  platformSignIn: boolean,
  session: { customerId?: string; anonymousId?: string }
) {
  const storage = {
    getLinkedCustomerId: jest.fn(async () => session.customerId),
    getAnonymousId: jest.fn(async () => session.anonymousId),
  }
  return new CommerceSessionProvider(storage as never, platformSignIn)
}

// The owner is what keeps commercetools' own sign-in on me(): sign-in links a customer for every provider
describe('CommerceSessionProvider: whom commerce acts for', () => {
  it("is nobody on the platform's own sign-in, even with a linked customer and a guest id", async () => {
    await expect(
      provider(true, { customerId: 'c1', anonymousId: 'g1' }).getOwner()
    ).resolves.toBeUndefined()
  })

  it('is the linked customer otherwise, before the guest', async () => {
    await expect(
      provider(false, { customerId: 'c1', anonymousId: 'g1' }).getOwner()
    ).resolves.toEqual({ customerId: 'c1' })
  })

  it("is the guest's anonymous id without a linked customer", async () => {
    await expect(
      provider(false, { anonymousId: 'g1' }).getOwner()
    ).resolves.toEqual({ anonymousId: 'g1' })
  })

  it('is nobody without either', async () => {
    await expect(provider(false, {}).getOwner()).resolves.toBeUndefined()
  })
})
