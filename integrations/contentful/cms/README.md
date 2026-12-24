# @integrations/contentful-cms

NestJS module that integrates [Contentful](https://www.contentful.com/) with the SHOPin storefront accelerator for CMS content. Provides `PageService` (pages by slug/locale/preview) and `LayoutService` (header/footer) via the Contentful GraphQL API.

## Overview

The module exposes a `ContentfulServiceProvider` that implements the BFF data-source content contract: `pageService` and `layoutService`. The BFF uses it to serve CMS pages and layout (header/footer) when `ContentfulApiModule` is imported in the BFF—then the provider is registered and the data-source factory uses it for content (e.g. for `commercetools-set`). If the module is not imported, the provider is not registered and the BFF uses the mock content fallback instead (see [Adding to the data source](#adding-to-the-data-source)).

## Environment Variables

All env are set in the **repo root `.env`**. See [root `.env.example`](../../../.env.example) for names and descriptions. This module uses:

- `CONTENTFUL_ACCESS_TOKEN` — Delivery API (published content)
- `CONTENTFUL_PREVIEW_ACCESS_TOKEN` — Preview API (draft content; optional)
- `CONTENTFUL_SPACE`, `CONTENTFUL_ENVIRONMENT`
- `CONTENTFUL_API_HOST` — host of the GraphQL API (optional; default `graphql.contentful.com`), e.g. `graphql.eu.contentful.com` for a space with EU data residency. The option `apiHost` in the shop config wins: `cms: { use: 'contentful', options: { apiHost: '…' } }`. A value that is not a plain host name stops the BFF at start. Image resizing, the live preview and the demo data loader (`npm run demo-data -w @integrations/contentful-demo`) still know Contentful's global hosts only, so the loader cannot fill a space with EU data residency.

## Service Provider

The module provides `ContentfulServiceProvider` with `pageService` and `layoutService`. It is registered under the token `CONTENTFUL_SERVICE_PROVIDER`. Inject that token and call `getServices()` to obtain the content services.

## Using it in a shop

Set `cms: 'contentful'` in `config/shop/shopin.config.ts` (or `npm run use cms contentful`), set the `CONTENTFUL_*` variables in `.env` (setup lists the ones it does not name yet), and run `npm run setup`. The BFF then serves pages and layout from `ContentfulServiceProviderImpl` (token `CONTENTFUL_SERVICE_PROVIDER`, `Port<'cms'>`).

## Content model and demo content

The content model and the demo content are one snapshot in **[@integrations/contentful-demo](../demo/README.md)**, loaded into an empty space by its demo-data command. At start the BFF logs that command when the space has no SHOPin content types.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
