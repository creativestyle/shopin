import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NewsletterSignUp } from '../newsletter-sign-up'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')

const TEXTS = {
  en: {
    text: "Newsletter sign-up isn't available online yet.",
    close: 'Close',
  },
  de: {
    text: 'Die Anmeldung zum Newsletter ist online noch nicht möglich.',
    close: 'Schließen',
  },
} as const

describe.each(['en', 'de'] as const)('NewsletterSignUp (%s)', (locale) => {
  const { text, close } = TEXTS[locale]

  function renderSignUp() {
    renderInLocale(<NewsletterSignUp label='Sign up' />, locale)
    return screen.getByRole('button', { name: 'Sign up' })
  }

  it('announces that it opens a dialog', () => {
    const button = renderSignUp()

    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('opens a named dialog with the placeholder text and moves focus into it', async () => {
    const user = userEvent.setup()
    await user.click(renderSignUp())

    const dialog = screen.getByRole('dialog', { name: 'Newsletter' })
    expect(dialog).toHaveAccessibleDescription(text)
    expect(screen.getByRole('button', { name: close })).toHaveFocus()
  })

  it('keeps focus in the dialog and hides the page behind it', async () => {
    const user = userEvent.setup()
    await user.click(renderSignUp())

    await user.tab()
    expect(screen.getByRole('button', { name: close })).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: close })).toHaveFocus()
    expect(
      screen.queryByRole('button', { name: 'Sign up' })
    ).not.toBeInTheDocument()
  })

  it.each([
    [
      'its Close button',
      (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByRole('button', { name: close })),
    ],
    [
      'Escape',
      (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}'),
    ],
  ])(
    'closes with %s and gives focus back to the button',
    async (_, closeIt) => {
      const user = userEvent.setup()
      const button = renderSignUp()
      await user.keyboard('{Tab}{Enter}')
      expect(screen.getByRole('dialog')).toBeInTheDocument()

      await closeIt(user)

      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      )
      expect(button).toHaveFocus()
    }
  )

  it('has no accessibility violations, closed or open', async () => {
    const user = userEvent.setup()
    const button = renderSignUp()
    await expectNoAxeViolations(document.body)

    await user.click(button)
    await expectNoAxeViolations(screen.getByRole('dialog'))
  })
})
