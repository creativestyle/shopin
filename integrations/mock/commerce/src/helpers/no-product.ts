// A slug or id starting with this finds no product, so the not-found page can be shown
const NO_PRODUCT_PREFIX = 'zzz'

export const isNoProduct = (slugOrId: string) =>
  slugOrId.toLocaleLowerCase().startsWith(NO_PRODUCT_PREFIX)
