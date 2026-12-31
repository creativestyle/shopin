# @integrations/contentful-cms

NestJS module that integrates [Contentful](https://www.contentful.com/) with the SHOPin storefront accelerator for CMS content. Provides `PageService` (pages by slug/locale/preview) and `LayoutService` (header/footer) via the Contentful GraphQL API.

## Overview

`ContentfulApiModule` registers the CMS port, `pageService` and `layoutService`, under the token `CONTENTFUL_SERVICE_PROVIDER`. The BFF serves pages and layout from it when the shop config chooses it: see [Using it in a shop](#using-it-in-a-shop).

## Environment Variables

All env are set in the **repo root `.env`**. See [root `.env.example`](../../../.env.example) for names and descriptions. This module uses:

- `CONTENTFUL_ACCESS_TOKEN` — Delivery API (published content)
- `CONTENTFUL_PREVIEW_ACCESS_TOKEN` — Preview API (draft content; optional)
- `CONTENTFUL_SPACE`, `CONTENTFUL_ENVIRONMENT`

## Using it in a shop

Set `cms: 'contentful'` in `config/shop/shopin.config.ts` (or `npm run use cms contentful`), set the `CONTENTFUL_*` variables in `.env` (setup lists the ones it does not name yet), and run `npm run setup`.

## Content model and demo content

The content model and the demo content are one snapshot in **[@integrations/contentful-demo](../demo/README.md)**, loaded into an empty space by its demo-data command. At start the BFF logs that command when the space has no SHOPin content types.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
