import { render, screen } from '@testing-library/react'
import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'
import { RegisterForm } from '../auth-register-form'

// The shared next-intl mock returns keys; the sentence needs the real messages. The terms strings have no ICU
// arguments, so a plain lookup renders them as next-intl does.
let mockMessages: object = enUS
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (key: string) =>
    `${ns}.${key}`
      .split('.')
      .reduce<unknown>(
        (node, part) => (node as Record<string, unknown>)[part],
        mockMessages
      ),
}))
// Mock ResizeObserver for Radix UI
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}))
jest.mock('../hooks/use-register', () => ({
  useRegister: () => ({ registerMutation: { mutateAsync: jest.fn() } }),
}))

describe('RegisterForm terms', () => {
  it.each([
    [
      'en-US',
      enUS,
      'I have read the terms and conditions and agree to have been informed about the privacy policy.',
    ],
    [
      'de-DE',
      deDE,
      'Ich habe die AGB gelesen und bin damit einverstanden, auf die Datenschutzerklärung hingewiesen worden zu sein.',
    ],
  ])('%s names the shop terms and no club', (_locale, messages, sentence) => {
    mockMessages = messages
    render(<RegisterForm />)
    // The checkbox is named by its label element. Its exact text is checked here because jsdom's name algorithm
    // puts a space before the closing "." that browsers don't add.
    const labelId = screen.getByRole('checkbox').getAttribute('aria-labelledby')
    expect(document.getElementById(labelId ?? '')?.textContent).toBe(sentence)
  })
})
