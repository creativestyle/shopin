/**
 * The mock commerce customer store the BFF links identities through: lookups by external id and e-mail,
 * linking a further identity, creating a customer for an identity. Mock customers never have a password,
 * so the BFF's rule "never link an identity to a customer with a password" can never be bypassed here.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NotFoundException } from '@nestjs/common'
import account from '../dist/services/account.service.js'

const { MockCustomerStore, MockCustomerService, customerStore } = account
const identity = (email, name) => ({
  subject: `idp|${email}`,
  email,
  emailVerified: true,
  ...(name ? { name } : {}),
})

// finding by external id and by e-mail (case-insensitive), and unknown ones: the kit's customer cases
// (commerce-contract.test.mjs)
test('create stores a mock customer with the name split into first and last name', async () => {
  const store = new MockCustomerStore()
  const id = await store.create(
    identity('Ann.Lee@example.com', 'Ann Marie Lee'),
    'idp:ann'
  )
  assert.match(id, /^mock-customer-/)
  const stored = customerStore.get(id)
  assert.equal(stored.firstName, 'Ann')
  assert.equal(stored.lastName, 'Marie Lee')
})

test('setExternalId links a second identity to the same customer', async () => {
  const store = new MockCustomerStore()
  const id = await store.create(identity('bo@example.com'), 'idp-a:bo')
  const before = customerStore.get(id).version
  await store.setExternalId(id, 'idp-b:bo')
  assert.equal((await store.findByExternalId('idp-b:bo'))?.id, id)
  assert.equal((await store.findByExternalId('idp-a:bo'))?.id, id)
  assert.equal(customerStore.get(id).version, before + 1)
})

test('setExternalId on an unknown customer fails and links nothing', async () => {
  const store = new MockCustomerStore()
  await assert.rejects(
    store.setExternalId('mock-customer-missing', 'idp:ghost'),
    NotFoundException
  )
  assert.equal(await store.findByExternalId('idp:ghost'), undefined)
})

test('no mock customer has a password, so none can be taken over by linking', async () => {
  const store = new MockCustomerStore()
  await store.create(identity('cy@example.com'), 'idp:cy')
  for (const c of customerStore.values()) {
    assert.equal((await store.findByEmail(c.email))?.hasPassword, false)
  }
})

test('My Data keeps salutation and date of birth: the identity provider never sends them, the shopper sets them here', async () => {
  const id = await new MockCustomerStore().create(
    identity('dora@example.com', 'Dora Day'),
    'idp:dora'
  )
  const customers = new MockCustomerService({ customerId: async () => id })
  assert.equal((await customers.getCurrentCustomer()).salutation, undefined)
  const updated = await customers.updateCustomer({
    firstName: 'Dora',
    lastName: 'Day',
    salutation: 'Ms',
    dateOfBirth: '1990-05-04',
  })
  assert.equal(updated.salutation, 'Ms')
  assert.equal(updated.dateOfBirth, '1990-05-04')
  assert.deepEqual(await customers.getCurrentCustomer(), updated)
  // cleared in the form: an empty value removes the field
  const cleared = await customers.updateCustomer({
    firstName: 'Dora',
    lastName: 'Day',
    salutation: '',
    dateOfBirth: '',
  })
  assert.equal(cleared.salutation, undefined)
  assert.equal(cleared.dateOfBirth, undefined)
})
