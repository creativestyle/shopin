import { CommercetoolsCustomerAddressService } from '../services/customer-address.service'

const customer = (version: number, addresses: { id: string }[] = []) => ({
  id: 'customer-1',
  email: 'anna@example.com',
  version,
  addresses,
})

type UpdateRequest = { body: { version: number; actions: unknown[] } }

const conflict = {
  statusCode: 409,
  body: { errors: [{ code: 'ConcurrentModification' }] },
}

/** A service over a client whose reads answer `versions` in turn and whose updates answer `updates` in turn. */
function createService(versions: number[], updates: (() => unknown)[]) {
  const read = jest.fn()
  for (const version of versions) {
    read.mockResolvedValueOnce({ body: customer(version) })
  }
  const update = jest.fn()
  for (const answer of updates) {
    update.mockImplementationOnce(async () => ({ body: answer() }))
  }
  const post = jest.fn<{ execute: jest.Mock }, [UpdateRequest]>(() => ({
    execute: update,
  }))
  const client = { me: () => ({ get: () => ({ execute: read }), post }) }
  const service = new CommercetoolsCustomerAddressService({
    getClient: jest.fn().mockResolvedValue(client),
  } as never)
  return { service, post }
}

const sentVersions = (post: jest.Mock<unknown, [UpdateRequest]>) =>
  post.mock.calls.map(([{ body }]) => body.version)

describe('CommercetoolsCustomerAddressService updates', () => {
  it('resends a refused update with the customer version read again', async () => {
    const { service, post } = createService(
      [3, 4],
      [
        () => {
          throw conflict
        },
        () => customer(5),
      ]
    )

    await service.setDefaultBillingAddress('address-1')

    expect(sentVersions(post)).toEqual([3, 4])
    expect(post.mock.calls[1]?.[0].body.actions).toEqual([
      { action: 'setDefaultBillingAddress', addressId: 'address-1' },
    ])
  })

  it('gives up after three refused attempts', async () => {
    const refuse = () => {
      throw conflict
    }
    const { service, post } = createService([3, 4, 5], [refuse, refuse, refuse])

    await expect(service.setDefaultShippingAddress('address-1')).rejects.toBe(
      conflict
    )
    expect(sentVersions(post)).toEqual([3, 4, 5])
  })

  it('rethrows any other error without resending', async () => {
    const taken = {
      statusCode: 409,
      body: { errors: [{ code: 'DuplicateField' }] },
    }
    const { service, post } = createService(
      [3],
      [
        () => {
          throw taken
        },
      ]
    )

    await expect(service.deleteAddress('address-1')).rejects.toBe(taken)
    expect(post).toHaveBeenCalledTimes(1)
  })

  it.each([
    [
      'adding an address',
      (service: CommercetoolsCustomerAddressService) =>
        service.addAddress({ country: 'DE' } as never),
    ],
    [
      'changing an address',
      (service: CommercetoolsCustomerAddressService) =>
        service.updateAddress({ id: 'address-1', country: 'DE' } as never),
    ],
  ])(
    'does not resend %s, which a second send would repeat',
    async (_, send) => {
      const { service, post } = createService(
        [3, 4],
        [
          () => {
            throw conflict
          },
        ]
      )

      await expect(send(service)).rejects.toBe(conflict)
      expect(post).toHaveBeenCalledTimes(1)
    }
  )

  it('links a new address with the version its adding returned', async () => {
    const { service, post } = createService(
      [3],
      [() => customer(4, [{ id: 'address-1' }]), () => customer(5)]
    )

    await expect(
      service.addAddress({ country: 'DE', isDefaultShipping: true } as never)
    ).resolves.toMatchObject({ id: 'address-1' })

    expect(sentVersions(post)).toEqual([3, 4])
  })
})
