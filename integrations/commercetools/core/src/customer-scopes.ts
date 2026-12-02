/** What customer and guest tokens are granted: commerce's `me()` calls. The API client must hold them to hand them out. */
export const CUSTOMER_TOKEN_SCOPES = [
  'view_published_products',
  'manage_my_payments',
  'manage_my_orders',
  'manage_my_profile',
  'manage_my_shopping_lists',
] as const
