# Integrations

Integration packages, one per vendor and category (`integrations/<vendor>/<category>`), used by the [BFF](../apps/bff) (Backend for Frontend) to connect the storefront to e‑commerce and CMS back ends. The shop config (`config/shop/shopin.config.ts`) chooses one integration per category; `npm run setup` installs only those and wires them into the BFF.

## Overview

| Vendor        | Category | Package                                                | Role                                                                                                                             |
| ------------- | -------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| commercetools | commerce | [**commercetools/commerce**](./commercetools/commerce) | Product catalog, cart, checkout, navigation, customer, and order services via [Commercetools](https://commercetools.com/)        |
| commercetools | auth     | [**commercetools/auth**](./commercetools/auth)         | Customer auth (login, registration, password reset, sessions) via Commercetools                                                  |
| commercetools | —        | [**commercetools/core**](./commercetools/core)         | What the commercetools parts share: the server-side client and error helpers                                                     |
| algolia       | search   | [**algolia/search**](./algolia/search)                 | Product search via [Algolia](https://www.algolia.com/)                                                                           |
| contentful    | cms      | [**contentful/cms**](./contentful/cms)                 | CMS content: pages and layout (header/footer) via [Contentful](https://www.contentful.com/) GraphQL API                          |
| contentful    | —        | [**contentful/migration**](./contentful/migration)     | Content model and demo content for Contentful (migrations / CMS-as-code)                                                         |
| mock          | commerce | [**mock/commerce**](./mock/commerce)                   | Mock catalog, cart, navigation, customers, orders and product search (also what search falls back to with no search integration) |
| mock          | cms      | [**mock/cms**](./mock/cms)                             | Mock pages, header and footer                                                                                                    |
| mock          | auth     | [**mock/auth**](./mock/auth)                           | Mock sign-in, sign-up and password reset, kept in BFF memory                                                                     |
| mock          | psp      | [**mock/psp**](./mock/psp)                             | The mock payment port and the demo payment page it redirects to                                                                  |
| mock          | —        | [**mock/core**](./mock/core)                           | What the mock parts share: the in-memory customers and sessions, and the sign-in hook                                            |

Each package is named `@integrations/<vendor>-<category>` after its folders (for example `@integrations/commercetools-auth`). The integrations of one category: `ls -d integrations/*/search`.

Every integration package has a descriptor (`src/descriptor.ts`, `defineIntegration` from `@core/integration-kit`): its category, name, description, the environment variables it reads, its options and the integrations it `requires`. Its index exports `integration`: the descriptor, its Nest module, and the token under which that module provides the category's port. A vendor that serves several categories keeps one package per category, so one part (say commercetools auth) is removed by deleting its folder (and its line in the shop config). Code its parts share goes into `integrations/<vendor>/core` (`@integrations/<vendor>-core`), which has no category and no descriptor, and comes along with any of the vendor's integrations.

## Boundaries

Each integration stands alone in its imports. A file in `integrations/<vendor>/<category>` may not import:

- another integration package (`@integrations/*` other than its own and its vendor's `core`),
- app, demo or test code (`@apps/*`, `@demo/*`, `@test/*`),
- a relative path that leaves its own folder.

`npm run lint:boundaries` (part of `npm run lint`) enforces this across the whole repo with the rules in [`core/eslint-config/rules/boundaries.js`](../core/eslint-config/rules/boundaries.js), configured in [`eslint.boundaries.config.mjs`](../eslint.boundaries.config.mjs). The same run checks the other direction: code outside `integrations/` imports no integration package and no vendor SDK, except the files that config's `ALLOW` list names, and no relative import path goes through an `integrations/` folder. `eslint-disable` comments have no effect on these rules. Code two vendors need goes into a `@core` package; code one vendor's parts share goes into its `integrations/<vendor>/core` (commercetools: one server client for `commerce` and `auth`).

Checkout hands the shopper to the payment integration's own page, and the provider returns to the shop's one return route (`/checkout/payment/return`), which asks the payment integration for the result. The mock's pretend provider page is `mock/psp`'s `./page` export: for a psp with such a page, `npm run setup` writes the git-ignored route `apps/presentation/app/[variant]/[locale]/demo/payment/[paymentId]/page.tsx` that renders it, so no route file the shop keeps imports it.

## How the BFF uses them

One line per category in `config/shop/shopin.config.ts` (`npm run use <category> <integration> …` changes it; pairs that need each other go in one call, e.g. `npm run use commerce commercetools auth commercetools`), then `npm run setup`. Setup refuses an unknown category or integration and a pairing that cannot work, before it changes anything. It writes the root workspaces, the BFF's dependencies and [`config/shop/src/integrations.generated.ts`](../config/shop/src/integrations.generated.ts), the one BFF file that imports integration packages. See the [BFF README – How it works](../apps/bff/README.md#how-it-works).

## Package READMEs

- [@integrations/commercetools-core](./commercetools/core/README.md)
- [@integrations/commercetools-commerce](./commercetools/commerce/README.md)
- [@integrations/commercetools-auth](./commercetools/auth/README.md)
- [@integrations/algolia-search](./algolia/search/README.md)
- [@integrations/contentful-cms](./contentful/cms/README.md)
- [@integrations/contentful-migration](./contentful/migration/README.md)
- [@integrations/mock-core](./mock/core/README.md)
- [@integrations/mock-commerce](./mock/commerce/README.md)
- [@integrations/mock-cms](./mock/cms/README.md)
- [@integrations/mock-auth](./mock/auth/README.md)
- [@integrations/mock-psp](./mock/psp/README.md)

## License

OSL-3.0 — see [root LICENSE](../LICENSE).
