# @integrations/algolia-search

NestJS module that serves product search from [Algolia](https://www.algolia.com/) for the SHOPin storefront accelerator. The BFF uses it for the `commercetools-algolia-set` data source: catalog, cart and checkout from commercetools, product search from Algolia.

## Overview

`AlgoliaApiModule` registers the Algolia client and the `ALGOLIA_SERVICE_PROVIDER`, whose `AlgoliaSearchService` implements the BFF's product-search contract. The mappers turn Algolia hits, facets and price ranges into SHOPin's product and facet types.

## Environment Variables

Env are set in the **repo root `.env`**. See [root `.env.example`](../../../.env.example) for descriptions and the API key permissions. The module uses `ALGOLIA_APP_ID`, `ALGOLIA_SEARCH_API_KEY` and `ALGOLIA_INDEX_NAME`; the sync also needs `ALGOLIA_WRITE_API_KEY` and the commercetools variables.

## Filling the index

The index is filled from commercetools by the sync script: it pushes every published product, syncs the filterable variant attributes and configures faceting. An index synced before prices were stored in the currency's own digits shows a high-precision price wrong (€0.1235 instead of €12.35) until the sync runs again, so run it with this release.

```sh
npm run sync -w @integrations/algolia-search            # from the repo root
npm run sync -w @integrations/algolia-search -- --dry-run
npm run sync -w @integrations/algolia-search -- --store-keys en-US:us-store,de-DE:eu-store  # overrides the shop config
```

### Prices

Each record holds the product's price per language: the regular amount (`price_<lang>_centAmount`), the amount after product discounts (`price_<lang>_currentCentAmount`, the regular amount when no discount applies) and, with a discount, the discounted amount (`price_<lang>_discountedCentAmount`). Search ranges, filters Min and Max, and sorts by price on the amount after product discounts, as category pages on commercetools do; Sale only keeps the products with a discounted amount. The sync makes the amount after discounts a facet, which the price range's minimum and maximum need. An index synced before that amount existed shows no price range, finds nothing within a Min or Max and sorts by the regular price until the sync runs again. So run this release's sync first, then deploy it: the records keep `price_<lang>_centAmount`, which the earlier release ranges, filters and sorts on.

### Filterable attributes

Each filterable variant attribute becomes a facet field listing the values of the product's variants: an enum value's label (a localized enum's label in each language, `attr_<name>_<lang>`), never its key, so search shows the labels category pages show; localized text per language; other values as they are. A filter on the search page carries the label it shows. An index synced before shows the keys of plain enums until the sync runs again, and a search link with a key then finds nothing after it.

### Store assortment

The sync reads each language's commercetools Store from `--store-keys`, else the `storeKeys` of the shop config's commercetools commerce options (as `npm run use demo` writes them; read from the config setup built), else `COMMERCETOOLS_STORE_KEYS`, and stops when a language has none. It reads the store's Product Selections and writes `outOfAssortmentLanguages` on each record: the languages (`de_DE`) whose store does not sell the product. Search and suggestions filter it out with a negative filter (`outOfAssortmentLanguages:-de_DE`), so an index synced before the attribute existed still returns every product. The API client needs `view_stores` and `view_product_selections`. Selection changes reach search at the next sync; variant-level selections do not hide a product here.

## Search keywords and synonyms

The sync copies each product's search keywords from commercetools (maintained per product and language in the Merchant Center, see [Search keywords](../../commercetools/commerce/README.md#search-keywords)) into its record, one field per language (`searchKeywords_en_US`, `searchKeywords_de_DE`); a product without keywords gets none. The sync makes those fields searchable after the names (a name match ranks first), and a search looks in the shopper's language only. So the same keywords find the same products as without Algolia; run the sync again after keywords change.

Synonym groups set in the Algolia dashboard (the index's **Synonyms**) work on top, for names and keywords alike; the sync keeps them. An index synced before the keyword fields existed is searched by names alone until the sync runs again.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
