import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { NotFoundException } from '@nestjs/common'
import { outcomes } from '@core/contracts/testing/mock-calls'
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
  const read = outcomes(
    ...versions.map((version) => ({
      resolve: { body: customer(version, [{ id: 'address-1' }]) },
    }))
  )
  const pending = [...updates]
  const update = mock.fn(async () => ({ body: pending.shift()?.() }))
  const post = mock.fn<(request: UpdateRequest) => { execute: typeof update }>(
    () => ({ execute: update })
  )
  const client = { me: () => ({ get: () => ({ execute: read }), post }) }
  const service = new CommercetoolsCustomerAddressService({
    getClient: async () => client,
  } as never)
  return { service, post }
}

const sentVersions = (post: ReturnType<typeof createService>['post']) =>
  post.mock.calls.map(({ arguments: [{ body }] }) => body.version)

const is = (expected: unknown) => (error: unknown) => error === expected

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

    assert.deepEqual(sentVersions(post), [3, 4])
    assert.deepEqual(post.mock.calls[1]?.arguments[0].body.actions, [
      { action: 'setDefaultBillingAddress', addressId: 'address-1' },
    ])
  })

  it('gives up after three refused attempts', async () => {
    const refuse = () => {
      throw conflict
    }
    const { service, post } = createService([3, 4, 5], [refuse, refuse, refuse])

    await assert.rejects(
      service.setDefaultShippingAddress('address-1'),
      is(conflict)
    )
    assert.deepEqual(sentVersions(post), [3, 4, 5])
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

    await assert.rejects(service.deleteAddress('address-1'), is(taken))
    assert.equal(post.mock.callCount(), 1)
  })

  for (const [name, send] of [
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
  ] as const) {
    it(`does not resend ${name}, which a second send would repeat`, async () => {
      const { service, post } = createService(
        [3, 4],
        [
          () => {
            throw conflict
          },
        ]
      )

      await assert.rejects(send(service), is(conflict))
      assert.equal(post.mock.callCount(), 1)
    })
  }

  it('changes an address with the version read before', async () => {
    const { service, post } = createService(
      [3],
      [() => customer(4, [{ id: 'address-1' }])]
    )

    const address = await service.updateAddress({
      id: 'address-1',
      country: 'DE',
    } as never)

    assert.equal(address.id, 'address-1')
    assert.deepEqual(sentVersions(post), [3])
  })

  it('refuses an address the customer does not have with 404, sending nothing', async () => {
    const { service, post } = createService([3], [])

    await assert.rejects(
      service.updateAddress({ id: 'address-2', country: 'DE' } as never),
      NotFoundException
    )
    assert.equal(post.mock.callCount(), 0)
  })

  it('links a new address with the version its adding returned', async () => {
    const { service, post } = createService(
      [3],
      [() => customer(4, [{ id: 'address-1' }]), () => customer(5)]
    )

    const address = await service.addAddress({
      country: 'DE',
      isDefaultShipping: true,
    } as never)
    assert.equal(address.id, 'address-1')

    assert.deepEqual(sentVersions(post), [3, 4])
  })
})
