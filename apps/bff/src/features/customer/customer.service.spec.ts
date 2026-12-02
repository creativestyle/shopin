import { CustomerService } from './customer.service'
import { runInRequest } from '../../common/request-store/request-store'

/** As the BFF calls it: while serving a request (its providers are read per request). */
const serving = <T>(fn: () => T): T => runInRequest({}, fn)

describe('CustomerService.changeCustomerPassword', () => {
  it('changes the password through the commerce customer API when no outside sign-in owns it, and a failure reaches the caller', async () => {
    const calls: string[] = []
    let fail = false
    const services = {
      customerService: {
        changeCustomerPassword: async () => {
          calls.push('change')
          if (fail) {
            throw new Error('wrong current password')
          }
        },
      },
    }
    const service = new CustomerService(
      services as never,
      {} as never,
      {} as never
    )
    const request = { currentPassword: 'old', newPassword: 'new-secret-1' }
    await serving(() => service.changeCustomerPassword(request))
    expect(calls).toEqual(['change'])
    fail = true
    await expect(
      serving(() => service.changeCustomerPassword(request))
    ).rejects.toThrow('wrong current password')
    expect(calls).toEqual(['change', 'change'])
  })
})
