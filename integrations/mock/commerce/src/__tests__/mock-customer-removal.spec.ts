import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { describe, it } from 'node:test'
import { NotFoundException } from '@nestjs/common'
import { getCustomer, saveCustomer } from '@integrations/mock-core'
import { MockCustomerRemovalHooksController } from '../test-hooks'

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

const hook = (served?: string) =>
  new MockCustomerRemovalHooksController({ get: () => served } as never)

describe('the customer removal hooks', () => {
  it('delete a customer, and block another, who is kept', () => {
    const deleted = customer()
    const blocked = customer()

    hook('true').delete(deleted)
    hook('true').block(blocked)

    assert.equal(getCustomer(deleted), undefined)
    assert.equal(getCustomer(blocked)?.blocked, true)
  })

  it('are not found unless MOCK_COMMERCE_TEST_HOOKS is exactly true, and change nothing', () => {
    const id = customer()
    for (const value of [undefined, '', 'TRUE', '1']) {
      assert.throws(() => hook(value).delete(id), NotFoundException)
      assert.throws(() => hook(value).block(id), NotFoundException)
    }
    assert.equal(getCustomer(id)?.blocked, undefined)
  })

  it('know only existing customers', () => {
    assert.throws(() => hook('true').delete('nobody'), NotFoundException)
    assert.throws(() => hook('true').block('nobody'), NotFoundException)
  })
})
