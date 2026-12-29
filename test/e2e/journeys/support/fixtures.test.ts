/**
 * A shop without sign-in skips the tests that need it, and runs the tests made
 * for it only there; a @webkit test the WebKit project would leave out fails.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  MOBILE_TAG,
  NO_SIGN_IN_TAG,
  SIGN_IN_TAG,
  signInSkip,
  WEBKIT_TAG,
  webkitTagError,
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

test('a @webkit test fails, saying why, only without @mobile', () => {
  assert.match(webkitTagError(['@desktop', WEBKIT_TAG]) ?? '', /@mobile/)
  assert.equal(webkitTagError([MOBILE_TAG, WEBKIT_TAG]), undefined)
  assert.equal(webkitTagError(['@desktop']), undefined)
})
