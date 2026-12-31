import { z } from 'zod'
import { SALUTATION_OPTIONS } from '@config/constants'
import { LocalizedStringApiResponseSchema } from './localized-string'
import { ProductVariantApiResponseSchema } from './product-variant'
import { ProductTypeReferenceApiResponseSchema } from './product-type'
import { readProductShape } from './product-projection'
import { ShippingMethodCustomApiResponseSchema } from './shipping-method-custom'

const TypedMoneyApiResponseSchema = z.object({
  centAmount: z.number(),
  currencyCode: z.string(),
  fractionDigits: z.number(),
  // highPrecision: the unrounded amount, in units of 10^-fractionDigits
  preciseAmount: z.number().optional(),
})

export type TypedMoneyApiResponse = z.infer<typeof TypedMoneyApiResponseSchema>

/** What to expand for the discounts' names, wherever a cart or an order reports a discount. */
export const DISCOUNT_EXPAND = [
  'lineItems[*].discountedPricePerQuantity[*].discountedPrice.includedDiscounts[*].discount',
  'shippingInfo.discountedPrice.includedDiscounts[*].discount',
  'shipping[*].shippingInfo.discountedPrice.includedDiscounts[*].discount',
  'discountOnTotalPrice.includedDiscounts[*].discount',
]

/** One discount's part of a reduced price. */
const DiscountedPortionApiResponseSchema = z.object({
  discount: z
    .object({
      id: z.string(),
      // Only when expanded; a Direct Discount has no name. An unreadable one costs the name, never the cart
      obj: z
        .object({ name: LocalizedStringApiResponseSchema.optional() })
        .optional()
        .catch(undefined),
    })
    .optional(),
  discountedAmount: TypedMoneyApiResponseSchema,
})

export type DiscountedPortionApiResponse = z.infer<
  typeof DiscountedPortionApiResponseSchema
>

export const CartLineItemVariantApiResponseSchema =
  ProductVariantApiResponseSchema.extend({
    images: z
      .array(
        z.object({
          url: z.string(),
        })
      )
      .optional(),
    prices: z
      .array(
        z.object({
          value: z.object({
            centAmount: z.number(),
            currencyCode: z.string(),
          }),
          discounted: z
            .object({
              value: z.object({
                centAmount: z.number(),
              }),
            })
            .optional(),
        })
      )
      .optional(),
  })

/** A line item's product as a published projection with its product type expanded: line items carry no product. */
export const LineItemProductApiResponseSchema = z.object({
  id: z.string(),
  masterVariant: ProductVariantApiResponseSchema,
  variants: z.array(ProductVariantApiResponseSchema).optional(),
  productType: ProductTypeReferenceApiResponseSchema.optional(),
})

/** The product as read, before `withVariants`. */
export const LineItemProductReadSchema =
  LineItemProductApiResponseSchema.extend(readProductShape)

export const InventoryModeApiResponseSchema = z.enum([
  'None',
  'TrackOnly',
  'ReserveOnOrder',
])

/** A line's quantities per address key (and, in `Multiple` mode, per shipping key). */
const ItemShippingDetailsApiResponseSchema = z.object({
  targets: z.array(
    z.object({
      addressKey: z.string(),
      quantity: z.number().int().nonnegative(),
      shippingMethodKey: z.string().optional(),
    })
  ),
  valid: z.boolean().optional(),
})

export const CartLineItemApiResponseSchema = z.object({
  id: z.string(),
  productId: z.string(),
  variantId: z.number().optional(),
  quantity: z.number().int().positive(),
  supplyChannel: z.object({ id: z.string() }).optional(),
  inventoryMode: InventoryModeApiResponseSchema.optional(),
  lineItemMode: z.string().optional(),
  shippingDetails: ItemShippingDetailsApiResponseSchema.optional(),
  name: LocalizedStringApiResponseSchema.optional(),
  productSlug: LocalizedStringApiResponseSchema.optional(),
  variant: CartLineItemVariantApiResponseSchema.optional(),
  totalPrice: TypedMoneyApiResponseSchema.optional(),
  // Cart discounts applied to this line item; totalPrice already has them deducted.
  discountedPricePerQuantity: z
    .array(
      z.object({
        quantity: z.number(),
        discountedPrice: z.object({
          includedDiscounts: z.array(DiscountedPortionApiResponseSchema),
        }),
      })
    )
    .optional(),
  price: z
    .object({
      value: TypedMoneyApiResponseSchema.extend({
        type: z.enum(['centPrecision', 'highPrecision']),
      }),
      discounted: z
        .object({
          value: z.object({
            centAmount: z.number(),
          }),
        })
        .optional(),
    })
    .optional(),
})

const AddressApiResponseSchema = z.object({
  key: z.string().optional(),
  salutation: z.enum([...SALUTATION_OPTIONS, '']).optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  streetName: z.string().optional(),
  streetNumber: z.string().optional(),
  additionalStreetInfo: z.string().optional(),
  postalCode: z.string().optional(),
  city: z.string().optional(),
  country: z.string().optional(),
  email: z.string().optional(),
})

// `id` is the line item's (or custom line item's) id
const DeliveryItemApiResponseSchema = z.object({
  id: z.string(),
  quantity: z.number().int().nonnegative(),
})

const ParcelApiResponseSchema = z.object({
  id: z.string(),
  trackingData: z
    .object({
      trackingId: z.string().optional(),
      carrier: z.string().optional(),
      isReturn: z.boolean().optional(),
    })
    .optional(),
})

export const DeliveryApiResponseSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  items: z.array(DeliveryItemApiResponseSchema),
  parcels: z.array(ParcelApiResponseSchema),
})

export type DeliveryApiResponse = z.infer<typeof DeliveryApiResponseSchema>

const ShippingInfoApiResponseSchema = z
  .object({
    shippingMethodName: z.string(),
    price: TypedMoneyApiResponseSchema,
    // Set only when a cart discount reduces shipping; `price` stays undiscounted.
    discountedPrice: z
      .object({
        value: TypedMoneyApiResponseSchema,
        includedDiscounts: z
          .array(DiscountedPortionApiResponseSchema)
          .optional(),
      })
      .optional(),
    shippingMethod: z
      .object({
        typeId: z.literal('shipping-method'),
        id: z.string(),
        // Only present when the request expands shippingInfo.shippingMethod
        obj: z
          .object({
            custom: ShippingMethodCustomApiResponseSchema,
          })
          .optional(),
      })
      .optional(),
    // Only on an order
    deliveries: z.array(DeliveryApiResponseSchema).optional(),
  })
  .optional()

export const ShippingModeApiResponseSchema = z.enum(['Single', 'Multiple'])

/** One shipping method of a `Multiple` cart, with its own address. */
const ShippingApiResponseSchema = z.object({
  shippingKey: z.string(),
  shippingInfo: ShippingInfoApiResponseSchema,
  shippingAddress: AddressApiResponseSchema,
})

const CustomLineItemApiResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  totalPrice: TypedMoneyApiResponseSchema,
})

const CustomFieldsApiResponseSchema = z
  .object({
    type: z
      .object({
        typeId: z.literal('type'),
        id: z.string(),
      })
      .optional(),
    fields: z.record(z.string(), z.unknown()).optional(),
  })
  .optional()

const PaymentSchema = z.object({
  typeId: z.literal('payment'),
  id: z.string(),
  paymentMethodInfo: z
    .object({
      method: z.string().optional(),
      paymentInterface: z.string().optional(),
      name: LocalizedStringApiResponseSchema.optional(),
    })
    .optional(),
  obj: z
    .object({
      version: z.number(),
      // The provider's payment id, set when the payment starts (one Payment per attempt)
      interfaceId: z.string().optional(),
      transactions: z
        .array(
          z.object({
            id: z.string(),
            type: z.string(),
            amount: TypedMoneyApiResponseSchema,
            state: z.string(),
            interactionId: z.string().optional(),
          })
        )
        .optional(),
      // Why its order was refused (KeptRefusalReason), once marked refund due; a connector may write its own text
      paymentStatus: z
        .object({ interfaceText: z.string().optional() })
        .optional(),
      paymentMethodInfo: z
        .object({
          method: z.string().optional(),
          paymentInterface: z.string().optional(),
          name: LocalizedStringApiResponseSchema.optional(),
        })
        .optional(),
      amountPlanned: TypedMoneyApiResponseSchema.optional(),
    })
    .optional(),
})

const PaymentInfoApiResponseSchema = z
  .object({
    payments: z.array(PaymentSchema).optional(),
  })
  .optional()

/** `code` is only present when `discountCodes[*].discountCode` is expanded. */
export const DiscountCodeInfoApiResponseSchema = z.object({
  discountCode: z.object({
    typeId: z.literal('discount-code'),
    id: z.string(),
    obj: z
      .object({
        code: z.string(),
      })
      .optional(),
  }),
  state: z.string(),
})

export type DiscountCodeInfoApiResponse = z.infer<
  typeof DiscountCodeInfoApiResponseSchema
>

export const CartApiResponseSchema = z.object({
  id: z.string(),
  version: z.number(),
  lineItems: z.array(CartLineItemApiResponseSchema).optional(),
  customLineItems: z.array(CustomLineItemApiResponseSchema).optional(),
  inventoryMode: InventoryModeApiResponseSchema.optional(),
  // How the total of a line with a highPrecision price is rounded to cents
  priceRoundingMode: z.string().optional(),
  totalPrice: TypedMoneyApiResponseSchema,
  taxedPrice: z
    .object({
      totalGross: TypedMoneyApiResponseSchema,
      totalNet: TypedMoneyApiResponseSchema,
    })
    .optional(),
  discountOnTotalPrice: z
    .object({
      discountedAmount: TypedMoneyApiResponseSchema,
      includedDiscounts: z.array(DiscountedPortionApiResponseSchema).optional(),
    })
    .optional(),
  // Set when product and cart discounts compete instead of adding up ("best deal"): the kind that won
  discountTypeCombination: z
    .object({ chosenDiscountType: z.string().optional() })
    .optional(),
  discountCodes: z.array(DiscountCodeInfoApiResponseSchema).optional(),
  billingAddress: AddressApiResponseSchema.optional(),
  shippingAddress: AddressApiResponseSchema.optional(),
  shippingInfo: ShippingInfoApiResponseSchema,
  shippingMode: ShippingModeApiResponseSchema.optional(),
  // `Multiple` mode: the methods, each with its address, and the addresses lines are sent to
  shipping: z.array(ShippingApiResponseSchema).optional(),
  itemShippingAddresses: z.array(AddressApiResponseSchema).optional(),
  paymentInfo: PaymentInfoApiResponseSchema,
  custom: CustomFieldsApiResponseSchema,
})

export type CartApiResponse = z.infer<typeof CartApiResponseSchema>
export type AddressApiResponse = z.infer<typeof AddressApiResponseSchema>
export type CartLineItemApiResponse = z.infer<
  typeof CartLineItemApiResponseSchema
>
export type CartLineItemVariantApiResponse = z.infer<
  typeof CartLineItemVariantApiResponseSchema
>
export type LineItemProductApiResponse = z.infer<
  typeof LineItemProductApiResponseSchema
>
