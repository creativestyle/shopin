import { BadRequestException } from '@nestjs/common'

/** The number commercetools knows a variant by; no id is no variant, and anything but a whole number is refused. */
export function variantNumber(variantId?: string): number | undefined {
  if (!variantId) {
    return undefined
  }
  if (!/^[1-9]\d{0,8}$/.test(variantId)) {
    throw new BadRequestException('Not a variant id')
  }
  return Number(variantId)
}
