// A product id starting with this is no product: not sold, and refused by the cart, which takes any other id
const NO_PRODUCT_PREFIX = 'zzz'

export const isNoProduct = (productId: string) =>
  productId.toLocaleLowerCase().startsWith(NO_PRODUCT_PREFIX)
