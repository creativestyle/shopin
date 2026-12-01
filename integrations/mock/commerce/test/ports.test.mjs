/**
 * Mock commerce's descriptor and port: the port loads lazily and declares its category (the BFF refuses a
 * mismatch). The port's services, built as the BFF builds them, run the contract suite (`commerce-contract`).
 * Search on mock data is the BFF's commerce search (its own test).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import descriptor from '../dist/shopin.js'

test('the descriptor serves commerce only, and its port declares that category', () => {
  const mock = descriptor.mock()
  assert.equal(mock.id, 'mock')
  assert.deepEqual(Object.keys(mock.ports), ['commerce'])
  assert.equal(mock.ports.commerce().category, 'commerce')
  assert.equal(mock.requires, undefined)
})
