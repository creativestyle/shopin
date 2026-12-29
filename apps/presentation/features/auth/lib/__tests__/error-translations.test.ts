import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'
import {
  getConfirmEmailErrorTranslationKey,
  getLoginErrorTranslationKey,
  getRegisterErrorTranslationKey,
  isSignInUnavailable,
} from '../error-translations'

function translationAt(messages: object, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages
    )
}

describe('auth error translations in a shop without sign-in', () => {
  it.each([
    ['sign-in', getLoginErrorTranslationKey],
    ['sign-up', getRegisterErrorTranslationKey],
    ['the email confirmation', getConfirmEmailErrorTranslationKey],
  ])('%s answers a 404 with the neutral message', (_, getKey) => {
    expect(getKey(404)).toBe('errors.accountsUnavailable')
  })

  it('takes only a 404 for a shop without sign-in', () => {
    expect(isSignInUnavailable(404)).toBe(true)
    for (const status of [400, 401, 403, 500, null, undefined]) {
      expect(isSignInUnavailable(status)).toBe(false)
    }
  })

  // Every form that can meet the 404 reads the message from its own namespace
  it.each([
    'account.signIn.errors.accountsUnavailable',
    'account.signUp.errors.accountsUnavailable',
    'account.registrationSuccess.errors.accountsUnavailable',
    'account.forgotPassword.errors.accountsUnavailable',
    'account.resetPassword.errors.accountsUnavailable',
    'account.myAccount.accountsUnavailable',
  ])('has %s in en-US and de-DE', (key) => {
    expect(typeof translationAt(enUS, key)).toBe('string')
    expect(typeof translationAt(deDE, key)).toBe('string')
  })
})
