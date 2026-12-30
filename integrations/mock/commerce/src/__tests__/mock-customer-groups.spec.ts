import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { describe, it } from 'node:test'
import { BadRequestException, NotFoundException } from '@nestjs/common'
import {
  customerOwner,
  getCustomer,
  guestOwner,
  saveCustomer,
} from '@integrations/mock-core'
import { MockCustomerHooksController } from '../test-hooks'
import { createCartService } from './create-cart-service'

const MEMBERS = 'mock-members'

function customerIn(customerGroupIds?: string[]) {
  const id = `mock-customer-${randomUUID()}`
  saveCustomer({
    id,
    email: `${id}@example.com`,
    version: 1,
    passwordHash: '',
    isEmailVerified: true,
    addresses: [],
    customerGroupIds,
  })
  return id
}

const hook = (served?: string) =>
  new MockCustomerHooksController({ get: () => served } as never)

/** The owner's cart with 2 items at 10.00 each. */
async function cartOf(owner?: string) {
  const service = createCartService(owner)
  const { id } = await service.createCart()
  const { lineItems } = await service.addToCart(id, 'p-1', undefined, 2)
  return { service, id, lineItemId: lineItems[0]!.id }
}

describe('mock discount code limited to a customer group', () => {
  it('takes MEMBERS10 off the items of a member of several groups', async () => {
    const member = customerIn(['mock-other', MEMBERS])
    const { service, id } = await cartOf(customerOwner(member))

    const cart = await service.addDiscountCode(id, 'MEMBERS10')

    assert.equal(cart.discountAmount?.regularPriceInCents, 1000)
    assert.equal(cart.grandTotal.regularPriceInCents, 1000)
  })

  for (const [who, owner] of [
    ['a guest', () => guestOwner('session-1')],
    ['a cart without an owner', () => undefined],
    ['a customer in no group', () => customerOwner(customerIn())],
    ['a customer in another group', () => customerOwner(customerIn(['vip']))],
  ] as const) {
    it(`refuses MEMBERS10 for ${who} and leaves the cart as is`, async () => {
      const { service, id } = await cartOf(owner())
      const before = await service.getCart(id)

      await assert.rejects(service.addDiscountCode(id, 'MEMBERS10'), {
        name: 'DiscountCodeError',
        reason: 'notApplicable',
      })
      assert.deepEqual(await service.getCart(id), before)
    })
  }

  it('stops applying at the next cart change once the customer left the group', async () => {
    const member = customerIn([MEMBERS])
    const { service, id, lineItemId } = await cartOf(customerOwner(member))
    await service.addDiscountCode(id, 'MEMBERS10')
    hook('true').setGroups(member, { customerGroupIds: [] })

    const cart = await service.updateCartItem(id, lineItemId, 3)

    assert.equal(cart.discountCodes?.[0]?.reason, 'notApplicable')
    assert.equal(cart.grandTotal.regularPriceInCents, 3000)
  })
})

describe('mock customer group hook', () => {
  it('is not found unless MOCK_COMMERCE_TEST_HOOKS is exactly true, and changes nothing', () => {
    const id = customerIn()
    for (const value of [undefined, '', 'TRUE']) {
      assert.throws(
        () => hook(value).setGroups(id, { customerGroupIds: [MEMBERS] }),
        NotFoundException
      )
    }
    assert.equal(getCustomer(id)?.customerGroupIds, undefined)
  })

  it('knows only existing customers, and refuses anything but a list of group ids', () => {
    assert.throws(
      () => hook('true').setGroups('nobody', { customerGroupIds: [] }),
      NotFoundException
    )
    const id = customerIn([MEMBERS])
    for (const customerGroupIds of [undefined, MEMBERS, [1], ['']]) {
      assert.throws(
        () => hook('true').setGroups(id, { customerGroupIds }),
        BadRequestException
      )
    }
    assert.throws(() => hook('true').setGroups(id), BadRequestException)
    assert.deepEqual(getCustomer(id)?.customerGroupIds, [MEMBERS])
  })
})
