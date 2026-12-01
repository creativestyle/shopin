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

test('change password (My Data): the current password is checked; the new one signs in, the old one no longer', async () => {
  const provider = new MockIdentityProvider()
  await flows.registerService.register({
    email: 'gil@example.com',
    password: 'first-pass-1',
  })
  const subject = 'mock-idp|gil@example.com'
  await assert.rejects(
    flows.changePasswordService.changePassword(subject, {
      currentPassword: 'wrong',
      newPassword: 'second-pass-2',
    }),
    (e) =>
      e.getStatus() === 400 &&
      e.getResponse().code === 'INVALID_CURRENT_PASSWORD'
  )
  await flows.changePasswordService.changePassword(subject, {
    currentPassword: 'first-pass-1',
    newPassword: 'second-pass-2',
  })
  await assert.rejects(
    provider.signIn({ email: 'gil@example.com', password: 'first-pass-1' })
  )
  const { identity: signedIn } = await provider.signIn({
    email: 'gil@example.com',
    password: 'second-pass-2',
  })
  assert.equal(signedIn.subject, subject)
})

test('change e-mail (My Data): moves the identity, unverified, password and subject kept; unchanged or taken e-mails refused', async () => {
  const provider = new MockIdentityProvider()
  await flows.registerService.register({
    email: 'hal@example.com',
    password: 'hal-pass-1',
  })
  const subject = 'mock-idp|hal@example.com'
  const change = (email, currentPassword = 'hal-pass-1') =>
    flows.changeEmailService.changeEmail(subject, { email, currentPassword })
  const code = (c, status) => (e) =>
    e.getStatus() === status && e.getResponse().code === c
  await assert.rejects(change('Hal@Example.com'), code('EMAIL_UNCHANGED', 400))
  await assert.rejects(change('bob@example.com'), code('EMAIL_IN_USE', 409))
  await assert.rejects(
    change('hal.new@example.com', 'wrong'),
    code('INVALID_CURRENT_PASSWORD', 400)
  )
  await change('Hal.New@example.com')
  await assert.rejects(
    provider.signIn({ email: 'hal@example.com', password: 'hal-pass-1' })
  )
  const { identity: moved } = await provider.signIn({
    email: 'hal.new@example.com',
    password: 'hal-pass-1',
  })
  assert.deepEqual(
    {
      subject: moved.subject,
      email: moved.email,
      verified: moved.emailVerified,
    },
    { subject, email: 'hal.new@example.com', verified: false }
  )
  // the session's re-check finds the identity by subject and gets the new address
  assert.equal(
    (await provider.refresh({ ...moved, email: 'hal@example.com' })).email,
    'hal.new@example.com'
  )
})

test('passwords are kept only as salted scrypt hashes (OWASP Password Storage), never as typed', async () => {
  const { passwords } = identity
  await flows.registerService.register({
    email: 'ida@example.com',
    password: 'ida-pass-1',
  })
  await flows.changePasswordService.changePassword('mock-idp|ida@example.com', {
    currentPassword: 'ida-pass-1',
    newPassword: 'ida-pass-2',
  })
  const typed = [MOCK_IDENTITY_PASSWORD, 'ida-pass-1', 'ida-pass-2']
  for (const [email, stored] of passwords) {
    assert.match(stored, /^[0-9a-f]{32}:[0-9a-f]{64}$/, email)
    assert.ok(!typed.some((p) => stored.includes(p)), email)
  }
  // the same password gets a different salt, so equal passwords do not show as equal hashes
  assert.notEqual(
    passwords.get('alice@example.com'),
    passwords.get('bob@example.com')
  )
})
