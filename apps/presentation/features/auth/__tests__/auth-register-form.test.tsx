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

// The loyalty club or its conditions: no shop can configure a loyalty programme yet.
const CLUB_WORDS = /shopinclub|teilnahmebedingungen/i

describe('RegisterForm terms', () => {
  it.each([
    ['en-US', enUS],
    ['de-DE', deDE],
  ])('%s links the shop terms and names no club', (_locale, messages) => {
    mockMessages = messages
    render(<RegisterForm />)
    // The checkbox is named by its label element.
    const labelId = screen.getByRole('checkbox').getAttribute('aria-labelledby')
    const label = document.getElementById(labelId ?? '')
    expect(
      Array.from(label?.querySelectorAll('a') ?? [], (a) =>
        a.getAttribute('href')
      )
    ).toEqual(['/terms', '/privacy'])
    expect(label?.textContent).not.toMatch(CLUB_WORDS)
  })
})

describe('RegisterForm', () => {
  it('posts natively, so a submit before hydration keeps the password out of the URL', () => {
    mockMessages = enUS
    render(<RegisterForm />)

    expect(document.querySelector('form')).toHaveAttribute('method', 'post')
  })
})
