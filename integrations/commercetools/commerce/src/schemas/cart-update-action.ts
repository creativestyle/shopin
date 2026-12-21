import { z } from 'zod'
import { SALUTATION_OPTIONS } from '@config/constants'

export const AddLineItemActionSchema = z.object({
  action: z.literal('addLineItem'),
  productId: z.string(),
  variantId: z.number().int().positive().optional(),
  quantity: z.number().int().positive(),
  distributionChannel: z
    .object({ typeId: z.literal('channel'), id: z.string() })
    .optional(),
})

export const ChangeLineItemQuantityActionSchema = z.object({
  action: z.literal('changeLineItemQuantity'),
  lineItemId: z.string(),
  quantity: z.number().int().positive(),
})

export const RemoveLineItemActionSchema = z.object({
  action: z.literal('removeLineItem'),
  lineItemId: z.string(),
})

export const SetBillingAddressActionSchema = z.object({
  action: z.literal('setBillingAddress'),
  address: z.object({
    salutation: z.enum([...SALUTATION_OPTIONS, '']).optional(),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    streetName: z.string().optional(),
    streetNumber: z.string().optional(),
    additionalStreetInfo: z.string().optional(),
    postalCode: z.string().optional(),
    city: z.string().optional(),
    country: z.string(),
    email: z.email().optional(),
  }),
})

export const SetShippingAddressActionSchema = z.object({
  action: z.literal('setShippingAddress'),
  address: z.object({
    salutation: z.enum([...SALUTATION_OPTIONS, '']).optional(),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    streetName: z.string().optional(),
    streetNumber: z.string().optional(),
    additionalStreetInfo: z.string().optional(),
    postalCode: z.string().optional(),
    city: z.string().optional(),
    country: z.string(),
    email: z.email().optional(),
  }),
})

export const SetShippingMethodActionSchema = z.object({
  action: z.literal('setShippingMethod'),
  shippingMethod: z
    .object({
      typeId: z.literal('shipping-method'),
      id: z.string(),
    })
    .optional(),
  // Keep shippingMethodId for backward compatibility, but prefer shippingMethod
  shippingMethodId: z.string().optional(),
})

const KeyedAddressSchema = SetShippingAddressActionSchema.shape.address.extend({
  key: z.string(),
})

const ShippingDetailsSchema = z.object({
  targets: z.array(
    z.object({
      addressKey: z.string(),
      quantity: z.number().int().nonnegative(),
      shippingMethodKey: z.string().optional(),
    })
  ),
})

/** `Multiple` mode; the server client only: the My Carts API does not take it (ShopCartUpdateAction). */
export const AddShippingMethodActionSchema = z.object({
  action: z.literal('addShippingMethod'),
  shippingKey: z.string(),
  shippingMethod: z.object({
    typeId: z.literal('shipping-method'),
    id: z.string(),
  }),
  shippingAddress: KeyedAddressSchema,
})

/** `Multiple` mode; the server client only. */
export const RemoveShippingMethodActionSchema = z.object({
  action: z.literal('removeShippingMethod'),
  shippingKey: z.string(),
})

export const AddItemShippingAddressActionSchema = z.object({
  action: z.literal('addItemShippingAddress'),
  address: KeyedAddressSchema,
})

export const RemoveItemShippingAddressActionSchema = z.object({
  action: z.literal('removeItemShippingAddress'),
  addressKey: z.string(),
})

/** Without `shippingDetails` the line's targets are removed. */
export const SetLineItemShippingDetailsActionSchema = z.object({
  action: z.literal('setLineItemShippingDetails'),
  lineItemId: z.string(),
  shippingDetails: ShippingDetailsSchema.optional(),
})

export const RecalculateCartActionSchema = z.object({
  action: z.literal('recalculate'),
  updateProductData: z.boolean().optional(),
})

export const SetCustomFieldActionSchema = z.object({
  action: z.literal('setCustomField'),
  name: z.string(),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
})

export const SetCustomTypeActionSchema = z.object({
  action: z.literal('setCustomType'),
  type: z.object({ typeId: z.literal('type'), key: z.string() }),
  fields: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
})

export const AddPaymentActionSchema = z.object({
  action: z.literal('addPayment'),
  payment: z.object({
    typeId: z.literal('payment'),
    id: z.string(),
  }),
})

export const RemovePaymentActionSchema = z.object({
  action: z.literal('removePayment'),
  payment: z.object({
    typeId: z.literal('payment'),
    id: z.string(),
  }),
})

export const AddDiscountCodeActionSchema = z.object({
  action: z.literal('addDiscountCode'),
  code: z.string(),
})

export const RemoveDiscountCodeActionSchema = z.object({
  action: z.literal('removeDiscountCode'),
  discountCode: z.object({
    typeId: z.literal('discount-code'),
    id: z.string(),
  }),
})

export const CartUpdateActionSchema = z.discriminatedUnion('action', [
  AddLineItemActionSchema,
  ChangeLineItemQuantityActionSchema,
  RemoveLineItemActionSchema,
  SetBillingAddressActionSchema,
  SetShippingAddressActionSchema,
  SetShippingMethodActionSchema,
  RecalculateCartActionSchema,
  SetCustomFieldActionSchema,
  SetCustomTypeActionSchema,
  AddPaymentActionSchema,
  RemovePaymentActionSchema,
  AddDiscountCodeActionSchema,
  RemoveDiscountCodeActionSchema,
  AddItemShippingAddressActionSchema,
  RemoveItemShippingAddressActionSchema,
  SetLineItemShippingDetailsActionSchema,
])

export type CartUpdateAction = z.infer<typeof CartUpdateActionSchema>

/** What the shop's own (server) client may send besides the shopper's actions. */
export const ShopCartUpdateActionSchema = z.discriminatedUnion('action', [
  ...CartUpdateActionSchema.options,
  AddShippingMethodActionSchema,
  RemoveShippingMethodActionSchema,
])

export type ShopCartUpdateAction = z.infer<typeof ShopCartUpdateActionSchema>
