import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AddressRequest } from '@core/contracts/address/address-base'
import { AddressForm } from '../address-form'

// Mock ResizeObserver for Radix UI
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}))

jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { projectCountries: ['DE', 'US'] } }),
}))

const NS = 'address.form'

const validValues: Partial<AddressRequest> = {
  salutation: '',
  firstName: 'Jane',
  lastName: 'Doe',
  email: 'jane@example.com',
  streetName: 'Hauptstraße',
  streetNumber: '5',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
}

function renderForm(
  props: Partial<React.ComponentProps<typeof AddressForm>> = {}
) {
  const onSubmit = jest.fn()
  render(
    <>
      <AddressForm
        formId='address-form'
        defaultValues={validValues}
        onSubmit={onSubmit}
        {...props}
      />
      <button
        type='submit'
        form='address-form'
      >
        submit
      </button>
    </>
  )
  return { onSubmit, user: userEvent.setup() }
}

describe('AddressForm', () => {
  it('rejects an empty street number', async () => {
    const { onSubmit, user } = renderForm({
      defaultValues: { ...validValues, streetNumber: '' },
    })

    await user.click(screen.getByRole('button', { name: 'submit' }))

    await waitFor(() =>
      expect(document.getElementById('streetNumber')).toHaveAttribute(
        'aria-invalid',
        'true'
      )
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('uses an email input', () => {
    renderForm()

    expect(
      screen.getByLabelText(`${NS}.fields.email`, { exact: false })
    ).toHaveAttribute('type', 'email')
  })

  it('shows the shared message, not the browser one, for an invalid email', async () => {
    const { onSubmit, user } = renderForm({
      defaultValues: { ...validValues, email: 'jane.example.com' },
    })

    await user.click(screen.getByRole('button', { name: 'submit' }))

    expect(
      await screen.findByText('common.errors.emailInvalid')
    ).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  const addressField = (field: string) =>
    screen.getByRole('textbox', {
      name: new RegExp(`^${NS}\\.fields\\.${field}\\*?$`),
    })

  it.each([
    ['firstName', 'given-name'],
    ['lastName', 'family-name'],
    ['streetName', 'address-line1'],
    ['additionalStreetInfo', 'address-line2'],
    ['postalCode', 'postal-code'],
    ['city', 'address-level2'],
    ['email', 'email'],
  ])('gives %s the autofill token %s', async (field, token) => {
    const { user } = renderForm()
    await user.click(
      screen.getByRole('button', { name: `${NS}.additionalAddressLine` })
    )

    expect(addressField(field)).toHaveAttribute('autocomplete', token)
  })

  it('gives the house number no autofill token, so it never claims line 2', () => {
    renderForm()

    expect(addressField('streetNumber')).not.toHaveAttribute('autocomplete')
  })

  it('gives the country select the autofill token country', () => {
    renderForm()

    // The native select Radix renders for the form, where autofill writes the code
    expect(document.querySelector('form select')).toHaveAttribute(
      'autocomplete',
      'country'
    )
  })

  it('labels the salutation radio group', () => {
    renderForm()

    expect(
      screen.getByRole('radiogroup', { name: `${NS}.fields.salutation` })
    ).toBeInTheDocument()
  })

  it('has no default address checkboxes unless asked for', () => {
    renderForm()

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('submits the chosen defaults when creating an address', async () => {
    const { onSubmit, user } = renderForm({ showDefaultAddressOptions: true })

    await user.click(
      screen.getByRole('checkbox', { name: `${NS}.defaultShipping` })
    )
    await user.click(screen.getByRole('button', { name: 'submit' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      isDefaultShipping: true,
    })
    expect(onSubmit.mock.calls[0][0].isDefaultBilling).toBeFalsy()
  })
})
