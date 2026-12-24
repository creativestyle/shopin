/**
 * A shop without sign-in skips the tests that need it, and runs the tests made
 * for it only there; one with the demo off skips the tests of the demo.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEMO_TAG,
  demoSkip,
  NO_SIGN_IN_TAG,
  SIGN_IN_TAG,
  signInSkip,
} from './fixtures'

test('a @sign-in test is skipped, saying why, only in a shop without sign-in', () => {
  assert.match(signInSkip([SIGN_IN_TAG], false) ?? '', /^sign-in: /)
  assert.equal(signInSkip([SIGN_IN_TAG], true), undefined)
})

test('a @no-sign-in test is skipped, saying why, only in a shop with sign-in', () => {
  assert.match(signInSkip([NO_SIGN_IN_TAG], true) ?? '', /^no-sign-in: /)
  assert.equal(signInSkip([NO_SIGN_IN_TAG], false), undefined)
})

test('a test with neither tag runs in both shops', () => {
  assert.equal(signInSkip(['@desktop'], true), undefined)
  assert.equal(signInSkip(['@desktop'], false), undefined)
})

test('a @demo test is skipped, saying why, only with the demo off', () => {
  assert.match(demoSkip([DEMO_TAG], false) ?? '', /^demo: /)
  assert.equal(demoSkip([DEMO_TAG], true), undefined)
  assert.equal(demoSkip(['@desktop'], false), undefined)
})
