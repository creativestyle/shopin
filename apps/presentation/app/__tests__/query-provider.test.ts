import { customerKeys } from '@/features/customer/customer-keys'
import { cartKeys } from '@/features/cart/cart-keys'
import { authMutationKeys } from '@/features/auth/auth-keys'
import { createQueryClient } from '../query-provider'

async function runMutation(
  mutationKey: readonly unknown[],
  queryClient = createQueryClient()
) {
  queryClient.setQueryData(customerKeys.me(), { id: 'customer-1' })
  queryClient.setQueryData(cartKeys.all, { id: 'cart-1' })
  await queryClient
    .getMutationCache()
    .build(queryClient, { mutationKey, mutationFn: async () => undefined })
    .execute(undefined)
  return queryClient
}

describe('query client auth handlers', () => {
  it.each([
    ['logout', authMutationKeys.logout()],
    ['a password change', authMutationKeys.changePassword()],
  ])('forget the signed-in customer and cart after %s', async (_, key) => {
    const queryClient = await runMutation(key)

    expect(queryClient.getQueryData(customerKeys.me())).toBeUndefined()
    expect(queryClient.getQueryData(cartKeys.all)).toBeUndefined()
  })

  it('keep the customer after a mutation that is not an auth one', async () => {
    const queryClient = await runMutation(['customer', 'update'])

    expect(queryClient.getQueryData(customerKeys.me())).toEqual({
      id: 'customer-1',
    })
  })
})
