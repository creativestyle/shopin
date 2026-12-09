import type { SupportedLocale } from '@config/constants'

/** A product's name and search keywords in one language, as a merchant keeps them in the back office. */
export interface SearchCatalogueText {
  name: string
  searchKeywords: string[]
}

export interface SearchCatalogueProduct {
  slug: string
  text: Record<SupportedLocale, SearchCatalogueText>
}

/** Products with search keywords per language; a term finding any of them finds only these, in this order. */
export const SEARCH_CATALOGUE: readonly SearchCatalogueProduct[] = [
  {
    slug: 'e2e-slim-fit-pants',
    text: {
      'en-US': {
        name: 'Slim Fit Pants',
        searchKeywords: ['trousers', 'slacks'],
      },
      'de-DE': {
        name: 'Slim Fit Hose',
        searchKeywords: ['Beinkleid', 'Buxe'],
      },
    },
  },
  {
    slug: 'e2e-cargo-pants',
    text: {
      'en-US': {
        name: 'Cargo Pants',
        searchKeywords: ['trousers', 'slacks'],
      },
      'de-DE': {
        name: 'Cargo Hose',
        searchKeywords: ['Beinkleid', 'Buxe'],
      },
    },
  },
  {
    slug: 'e2e-merino-sweater',
    text: {
      'en-US': { name: 'Merino Sweater', searchKeywords: ['jumper'] },
      'de-DE': { name: 'Merino Pulli', searchKeywords: ['Strickpullover'] },
    },
  },
]

function catalogueText(
  product: SearchCatalogueProduct,
  language: string
): SearchCatalogueText | undefined {
  return product.text[language as SupportedLocale]
}

// The text starts with the term or has a word that does
function hasWordStarting(text: string, term: string): boolean {
  const lowerText = text.toLocaleLowerCase()
  return lowerText.startsWith(term) || lowerText.includes(` ${term}`)
}

/** The catalogue products with a word of their name or a search keyword in `language` starting with `query`, in catalogue order. */
export function findSearchCatalogueProducts(
  query: string,
  language: string
): { slug: string; name: string }[] {
  const term = query.trim().toLocaleLowerCase()
  if (!term) {
    return []
  }
  return SEARCH_CATALOGUE.flatMap((product) => {
    const text = catalogueText(product, language)
    if (!text) {
      return []
    }
    const matches = [text.name, ...text.searchKeywords].some((value) =>
      hasWordStarting(value, term)
    )
    return matches ? [{ slug: product.slug, name: text.name }] : []
  })
}

/** The catalogue name of the product at `slug` in `language`, if the catalogue has it. */
export function getSearchCatalogueName(
  slug: string,
  language: string
): string | undefined {
  const product = SEARCH_CATALOGUE.find((p) => p.slug === slug)
  return product && catalogueText(product, language)?.name
}
