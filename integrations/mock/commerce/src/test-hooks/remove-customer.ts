import { NotFoundException } from '@nestjs/common'
import {
  deleteCustomer,
  getCustomer,
  saveCustomer,
} from '@integrations/mock-core'

/** Back office for tests: the customer deleted, or blocked (kept, but gone for the shop). */
export function removeCustomer(
  customerId: string,
  as: 'deleted' | 'blocked'
): void {
  const customer = getCustomer(customerId)
  if (!customer) {
    throw new NotFoundException(`No customer: ${customerId}`)
  }
  if (as === 'deleted') {
    deleteCustomer(customerId)
    return
  }
  saveCustomer({ ...customer, blocked: true, version: customer.version + 1 })
}
