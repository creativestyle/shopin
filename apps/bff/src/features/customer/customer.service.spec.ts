import { CustomerService } from './customer.service'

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
    await service.changeCustomerPassword(request)
    expect(calls).toEqual(['change'])
    fail = true
    await expect(service.changeCustomerPassword(request)).rejects.toThrow(
      'wrong current password'
    )
    expect(calls).toEqual(['change', 'change'])
  })
})
