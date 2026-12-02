import { CustomerService } from '../customer.service'
import { runInRequest } from '../../../common/request-store/request-store'

/** As the BFF calls it: while serving a request (its providers are read per request). */
const serving = <T>(fn: () => T): T => runInRequest({}, fn)

const REQUEST = { email: 'new@example.com', currentPassword: 'secret123' }

function createService(customer: object) {
  const changeCustomerEmail = jest.fn().mockResolvedValue(customer)
  const generateEmailToken = jest
    .fn()
    .mockResolvedValue({ emailToken: 'token-1' })
  const services = { customerService: { changeCustomerEmail } }
  const ports = {
    auth: {
      accountFlows: { generateEmailTokenService: { generateEmailToken } },
    },
  }
  return {
    service: new CustomerService(
      services as never,
      {} as never,
      ports as never
    ),
    generateEmailToken,
  }
}

describe('CustomerService.changeCustomerEmail', () => {
  it('returns a verification token for the new, unverified email', async () => {
    const customer = { id: 'c1', email: REQUEST.email, isEmailVerified: false }
    const { service, generateEmailToken } = createService(customer)

    await expect(
      serving(() => service.changeCustomerEmail(REQUEST))
    ).resolves.toEqual({
      customer,
      emailToken: 'token-1',
    })
    expect(generateEmailToken).toHaveBeenCalledWith({ email: REQUEST.email })
  })

  it('returns no token when the email is still verified', async () => {
    const customer = { id: 'c1', email: REQUEST.email, isEmailVerified: true }
    const { service, generateEmailToken } = createService(customer)

    await expect(
      serving(() => service.changeCustomerEmail(REQUEST))
    ).resolves.toEqual({
      customer,
    })
    expect(generateEmailToken).not.toHaveBeenCalled()
  })
})
