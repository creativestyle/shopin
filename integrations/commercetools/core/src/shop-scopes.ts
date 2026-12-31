import { CUSTOMER_TOKEN_SCOPES } from './customer-scopes'

/** A scope the API client needs; a list is any one of them. Scopes count literally: commercetools advises against
 * relying on one implying another. */
export type Need = string | readonly string[]

/** Every commercetools shop: the client hands these to customer and guest tokens, and uses these for its own calls. */
const ALWAYS: readonly Need[] = [
  ...CUSTOMER_TOKEN_SCOPES,
  'create_anonymous_token',
  'view_categories',
  'view_products',
  'view_stores',
  // the store's product selections, and a product's assignments to them
  'view_product_selections',
  'view_project_settings',
  'manage_customers',
  'view_customers',
  // a paid cart's order and the payment that paid it, when the provider confirms it, with no shopper session
  'manage_orders',
  'manage_payments',
  'view_payments',
]

/** Customers and guests commercetools did not sign in: the project API acts for them (manage_customers: above). */
const OUTSIDE_SIGN_IN: readonly Need[] = [
  'manage_shopping_lists',
  // shipping methods for a cart
  ['view_shipping_methods', 'view_orders'],
  // the list of ended sessions, a Custom Object per customer
  'manage_key_value_documents',
]

/**
 * The cart fields the shopper may set: names of fields of the cart Type (`shopin-cart`). Commerce's `cartFields`
 * reads them; any name here also gives the shop's API client `view_types`.
 */
export const CART_WRITABLE_FIELDS: readonly string[] = []

/**
 * The attribute groups the product page shows: their keys in Merchant Center, in display order. An attribute in none
 * of them never leaves the BFF, unless shoppers choose a variant by it. Any key here also gives the shop's API client
 * `view_attribute_groups`.
 */
export const PRODUCT_ATTRIBUTE_GROUPS: readonly string[] = []

/** The scopes the running shop's API client needs. */
export function shopScopes(outsideSignIn: boolean): readonly Need[] {
  return [
    ...ALWAYS,
    ...(outsideSignIn ? OUTSIDE_SIGN_IN : []),
    // The cart Type's id, to tell it from another Type on a cart
    ...(CART_WRITABLE_FIELDS.length ? ['view_types'] : []),
    ...(PRODUCT_ATTRIBUTE_GROUPS.length ? ['view_attribute_groups'] : []),
  ]
}

/** The needed scopes a granted scope string lacks (`manage_project` covers them all). */
export function lackingScopes(
  granted: string,
  projectKey: string,
  needs: readonly Need[]
): string[] {
  const scopes = new Set(granted.split(' '))
  if (scopes.has(`manage_project:${projectKey}`)) {
    return []
  }
  return needs
    .map((need) => [need].flat())
    .filter(
      (anyOf) => !anyOf.some((scope) => scopes.has(`${scope}:${projectKey}`))
    )
    .map((anyOf) => anyOf.join(' or '))
}
