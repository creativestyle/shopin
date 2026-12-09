# @integrations/algolia-search

NestJS module that serves product search from [Algolia](https://www.algolia.com/) for the SHOPin storefront accelerator. The BFF uses it for the `commercetools-algolia-set` data source: catalog, cart and checkout from commercetools, product search from Algolia.

## Overview

`AlgoliaApiModule` registers the Algolia client and the `ALGOLIA_SERVICE_PROVIDER`, whose `AlgoliaSearchService` implements the BFF's product-search contract. The mappers turn Algolia hits, facets and price ranges into SHOPin's product and facet types.

## Environment Variables

Env are set in the **repo root `.env`**. See [root `.env.example`](../../../.env.example) for descriptions and the API key permissions. The module uses `ALGOLIA_APP_ID`, `ALGOLIA_SEARCH_API_KEY` and `ALGOLIA_INDEX_NAME`; the sync also needs `ALGOLIA_WRITE_API_KEY` and the commercetools variables.

## Filling the index

The index is filled from commercetools by the sync script: it pushes every published product, syncs the filterable variant attributes and configures faceting.

```sh
npm run sync -w @integrations/algolia-search            # from the repo root
npm run sync -w @integrations/algolia-search -- --dry-run
npm run sync -w @integrations/algolia-search -- --store-keys en-US:us-store,de-DE:eu-store  # overrides the shop config
```

### Store assortment

The sync reads each language's commercetools Store from `--store-keys`, else the `storeKeys` of the shop config's commercetools commerce options (as `npm run use demo` writes them; read from the config setup built), else `COMMERCETOOLS_STORE_KEYS`, and stops when a language has none. It reads the store's Product Selections and writes `outOfAssortmentLanguages` on each record: the languages (`de_DE`) whose store does not sell the product. Search and suggestions filter it out with a negative filter (`outOfAssortmentLanguages:-de_DE`), so an index synced before the attribute existed still returns every product. The API client needs `view_stores` and `view_product_selections`. Selection changes reach search at the next sync; variant-level selections do not hide a product here.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
