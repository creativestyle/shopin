/**
 * The mock identity provider's account flows keep what the mock commerce did before the identity split: one-time
 * tokens returned to the caller (no mail), valid for an hour and once; confirm e-mail verifies the identity; forgot
 * password answers `success: false` for an unknown e-mail; reset password changes the password and names the subject
 * whose sessions the BFF revokes; register leaves the e-mail unverified until it is confirmed.
 */
import { test } from 'node:test'
import { ConflictException } from '@nestjs/common'
import assert from 'node:assert/strict'
import identity from '../dist/identity.js'
import fixtures from '../dist/fixtures.js'

const { MockIdentityProvider } = identity
const { MOCK_IDENTITY_PASSWORD } = fixtures
const flows = new MockIdentityProvider().accountFlows

test('generate e-mail token: a token for a known e-mail, none for an unknown one', async () => {
  const { emailToken } =
    await flows.generateEmailTokenService.generateEmailToken({
      email: 'Bob@Example.com',
    })
  assert.equal(typeof emailToken, 'string')
  assert.deepEqual(
    await flows.generateEmailTokenService.generateEmailToken({
      email: 'nobody@example.com',
    }),
    { emailToken: undefined }
  )
})

test('confirm e-mail verifies the identity once; an unknown token is invalid', async () => {
  const idp = new MockIdentityProvider()
  const bob = { subject: 'mock-idp|bob', email: 'bob@example.com' }
  assert.equal((await idp.refresh(bob)).emailVerified, false)
  const { emailToken } =
    await flows.generateEmailTokenService.generateEmailToken({
      email: bob.email,
    })
  assert.deepEqual(
    await flows.confirmEmailService.confirmEmail({ tokenValue: emailToken }),
    { success: true }
  )
  assert.equal((await idp.refresh(bob)).emailVerified, true)
  // used once
  assert.deepEqual(
    await flows.confirmEmailService.confirmEmail({ tokenValue: emailToken }),
    { success: false, statusCode: 400, message: 'token_invalid' }
  )
  assert.deepEqual(
    await flows.confirmEmailService.confirmEmail({ tokenValue: 'made-up' }),
    { success: false, statusCode: 400, message: 'token_invalid' }
  )
})

test('a token older than an hour is expired', async (t) => {
  const { emailToken } =
    await flows.generateEmailTokenService.generateEmailToken({
      email: 'carol@example.com',
    })
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 60 * 60 * 1000 + 1)
  assert.deepEqual(
    await flows.confirmEmailService.confirmEmail({ tokenValue: emailToken }),
    { success: false, statusCode: 400, message: 'token_expired' }
  )
})

test('forgot password: a reset token for a known e-mail, success false for an unknown one', async () => {
  const known = await flows.forgotPasswordService.forgotPassword({
    email: 'alice@example.com',
  })
  assert.equal(known.success, true)
  assert.equal(typeof known.passwordResetToken, 'string')
  assert.deepEqual(
    await flows.forgotPasswordService.forgotPassword({
      email: 'nobody@example.com',
    }),
    { success: false }
  )
})

test('reset password sets the new password, returns the subject, and works once', async () => {
  const idp = new MockIdentityProvider()
  const { passwordResetToken } =
    await flows.forgotPasswordService.forgotPassword({
      email: 'carol@example.com',
    })
  assert.deepEqual(
    await flows.resetPasswordService.resetPassword({
      tokenValue: passwordResetToken,
      newPassword: 'new-secret-1',
    }),
    { success: true, subject: 'mock-idp|carol' }
  )
  const { identity: signedIn } = await idp.signIn({
    email: 'carol@example.com',
    password: 'new-secret-1',
  })
  assert.equal(signedIn.subject, 'mock-idp|carol')
  await assert.rejects(
    idp.signIn({ email: 'carol@example.com', password: MOCK_IDENTITY_PASSWORD })
  )
  assert.deepEqual(
    await flows.resetPasswordService.resetPassword({
      tokenValue: passwordResetToken,
      newPassword: 'other-secret-2',
    }),
    { success: false, statusCode: 400, message: 'token_invalid' }
  )
})

test('register creates an unverified identity; its e-mail token confirms it; a duplicate e-mail conflicts', async () => {
  const idp = new MockIdentityProvider()
  const request = {
    email: ' Dana@Example.com',
    password: 'secret-1',
    firstName: 'Dana',
    lastName: 'New',
    acceptTerms: true,
  }
  assert.deepEqual(await flows.registerService.register(request), {
    success: true,
  })
  // signs in, but unverified: the BFF links no customer until the e-mail is confirmed
  const { identity: before } = await idp.signIn({
    email: 'dana@example.com',
    password: 'secret-1',
  })
  assert.deepEqual(before, {
    subject: 'mock-idp|dana@example.com',
    email: 'dana@example.com',
    emailVerified: false,
    name: 'Dana New',
  })
  const { emailToken } =
    await flows.generateEmailTokenService.generateEmailToken({
      email: 'dana@example.com',
    })
  assert.deepEqual(
    await flows.confirmEmailService.confirmEmail({ tokenValue: emailToken }),
    { success: true }
  )
  assert.equal((await idp.refresh(before)).emailVerified, true)
  await assert.rejects(
    flows.registerService.register(request),
    ConflictException
  )
})
