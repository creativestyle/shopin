# Integrations

Integration packages, one per vendor and category (`integrations/<vendor>/<category>`), used by the [BFF](../apps/bff) (Backend for Frontend) to connect the storefront to e‑commerce and CMS back ends. The shop config (`config/shop/shopin.config.ts`) chooses one integration per category; `npm run setup` installs only those and wires them into the BFF.

## Overview

| Vendor        | Category       | Package                                                  | Role                                                                                                                             |
| ------------- | -------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| commercetools | commerce       | [**commercetools/commerce**](./commercetools/commerce)   | Product catalog, cart, checkout, navigation, customer, and order services via [Commercetools](https://commercetools.com/)        |
| commercetools | auth           | [**commercetools/auth**](./commercetools/auth)           | Customer auth (login, registration, password reset, sessions) via Commercetools                                                  |
| commercetools | —              | [**commercetools/core**](./commercetools/core)           | What the commercetools parts share: the server-side client and error helpers                                                     |
| commercetools | —              | [**commercetools/bootstrap**](./commercetools/bootstrap) | Sets up an empty commercetools project for SHOPin (`npm run bootstrap -w @integrations/commercetools-bootstrap`)                 |
| algolia       | search         | [**algolia/search**](./algolia/search)                   | Product search via [Algolia](https://www.algolia.com/)                                                                           |
| contentful    | cms            | [**contentful/cms**](./contentful/cms)                   | CMS content: pages and layout (header/footer) via [Contentful](https://www.contentful.com/) GraphQL API                          |
| contentful    | —              | [**contentful/demo**](./contentful/demo)                 | Content model and demo content for Contentful, as one snapshot loaded with Contentful's import tool                              |
| mock          | commerce       | [**mock/commerce**](./mock/commerce)                     | Mock catalog, cart, navigation, customers, orders and product search (also what search falls back to with no search integration) |
| mock          | cms            | [**mock/cms**](./mock/cms)                               | Mock pages, header and footer                                                                                                    |
| mock          | auth           | [**mock/auth**](./mock/auth)                             | Mock sign-in, sign-up and password reset, kept in BFF memory                                                                     |
| mock          | psp            | [**mock/psp**](./mock/psp)                               | The mock payment port and the demo payment page it redirects to                                                                  |
| mock          | bot-protection | [**mock/bot-protection**](./mock/bot-protection)         | Mock bot protection: a request without a token passes; a token must be one it issued                                             |
| mock          | —              | [**mock/core**](./mock/core)                             | What the mock parts share: the in-memory customers and sessions, and the sign-in hook                                            |

Each package is named `@integrations/<vendor>-<category>` after its folders (for example `@integrations/commercetools-auth`). The integrations of one category: `ls -d integrations/*/search`.

Every integration package has a descriptor (`src/descriptor.ts`, `defineIntegration` from `@core/integration-kit`): its category, name, description, the environment variables it reads and which are `secrets`, whether it is a `mock`, its options and the integrations it `requires`. Its index exports `integration`: the descriptor, its Nest module, and the token under which that module provides the category's port. A vendor that serves several categories keeps one package per category, so one part (say commercetools auth) is removed by deleting its folder (and its line in the shop config). Code its parts share goes into `integrations/<vendor>/core` (`@integrations/<vendor>-core`), which has no category and no descriptor, and comes along with any of the vendor's integrations.

## Boundaries

Each integration stands alone. A package sits at `integrations/<vendor>/<folder>` and is named `@integrations/<vendor>-<folder>`. A file in it imports only:

- its own files (no relative path out of its folder) and its vendor's `core`, never another integration,
- the kit's author API (`@core/integration-kit`, and in its tests `@core/integration-kit/testing`, the contract suite); its `/core` fails the lint and the type check (`@core/typescript-config/integration.json`, which maps it to a file that is a type error),
- Node builtins and the packages its own `package.json` declares (`@core/contracts`, `@core/i18n`, `@config/constants`, a shared `@core` package, its SDK; for a type-only import, its `@types` package), never app, demo or test code.

It never reaches `process`: it reads the environment through Nest's `ConfigService`, or what the host passes in (a CMS's `./preview` gets the variables its descriptor declares). The package's `scripts/` folder and a tooling package (no descriptor and not a vendor's `core`, e.g. `contentful/demo`) are command-line tools, outside that rule.

`npm run lint:boundaries` (part of `npm run lint`) enforces this across the whole repo with the rules in [`core/eslint-config/rules/boundaries.js`](../core/eslint-config/rules/boundaries.js), configured in [`eslint.boundaries.config.mjs`](../eslint.boundaries.config.mjs). The same run checks the other direction: code outside `integrations/` imports no integration package and no vendor SDK except the composition roots setup writes, `apps/`, `core/` and `config/constants` import no demo package, `apps/` and `core/` name no vendor and branch on no provider id, and no relative import path goes through an `integrations/` folder. There is no list of exceptions, and `eslint-disable` comments have no effect on these rules. Code two vendors need goes into a `@core` package; code one vendor's parts share goes into its `integrations/<vendor>/core` (commercetools: one server client for `commerce` and `auth`).

Checkout hands the shopper to the payment integration's own page, and the provider returns to the shop's one return route (`/checkout/payment/return`), which asks the payment integration for the result. A psp that brings its own pretend provider page (the mock's `./page` export) is re-exported by `npm run setup` in the storefront's server wiring (`apps/presentation/lib/integrations.generated.ts`, `PaymentPage`); the route `/demo/payment/<payment id>` renders it and answers 404 when the configured psp has none.

## How the BFF uses them

One line per category in `config/shop/shopin.config.ts` (`npm run use <category> <integration> …` changes it; pairs that need each other go in one call, e.g. `npm run use commerce mock auth mock`; an integration with a required option, such as commercetools commerce's `storeKeys`, is written by hand or by `npm run use demo`, unless a variable gives it, such as `COMMERCETOOLS_STORE_KEYS`), then `npm run setup`. `use` edits a category's value only while it is on one line, so keep the shop config out of format-on-save, or format it back to one line per category. Setup refuses an unknown category or integration and a pairing that cannot work, before it changes anything. It writes the root workspaces, the BFF's dependencies and [`config/shop/src/integrations.generated.ts`](../config/shop/src/integrations.generated.ts), the one BFF file that imports integration packages. See the [BFF README – How it works](../apps/bff/README.md#how-it-works).

`npm run use <category> none` leaves a category out again: its whole line goes, a comment at the end of that line included. A blank or comment line right above it is refused (it would stay behind, where switching back cannot put it): move or remove it by hand first. A switch away from a choice with options outside the demo, or `none` on a category that holds one, is refused, since switching back could not give the options back: move them aside by hand first, or use `npm run use demo` (`npm run use demo off` then refuses to drop them until that choice is the default again, e.g. `npm run use commerce commercetools`). Switching and switching back gives the config, the files setup writes and `package-lock.json` back byte for byte, for a config with trailing commas as Prettier writes it and its categories in the order commerce, search, cms, psp, auth, then the declared ones, as the committed config has them (a re-added line goes after the nearest category before it in that order; a key added after a last line without a comma adds that comma, and leaving the key out again keeps it); the lock only while no newer version matching an integration's dependency ranges was published in between (npm resolves them again). Setup never writes `.env`: it lists the variables the configured integrations read that `.env` does not name yet.

A shop can add its own kinds of category next to SHOPin's: declare them in the config and give each a line (`categories: ['reviews'], reviews: 'acme'`, with `satisfies ShopConfig<'reviews'>`). Its integrations live in `integrations/<vendor>/<category>` like SHOPin's; the BFF imports their Nest module, and a BFF feature module reaches the configured integration's port through `DataSourceFactory` (`own<ReviewsPort>('reviews')`; an undeclared category is refused), never by a vendor's token. Routes for the category go into that feature module (controller → service → port), which `AppModule` mounts behind `serves('reviews')`, so `npm run use reviews none` takes them down, behind the BFF's guards (CSRF, throttling) like every other route; an integration declares no controllers. A category neither SHOPin's nor declared is still refused.

## Package READMEs

- [@integrations/commercetools-core](./commercetools/core/README.md)
- [@integrations/commercetools-commerce](./commercetools/commerce/README.md)
- [@integrations/commercetools-auth](./commercetools/auth/README.md)
- [@integrations/commercetools-bootstrap](./commercetools/bootstrap/README.md)
- [@integrations/algolia-search](./algolia/search/README.md)
- [@integrations/contentful-cms](./contentful/cms/README.md)
- [@integrations/contentful-demo](./contentful/demo/README.md)
- [@integrations/mock-core](./mock/core/README.md)
- [@integrations/mock-commerce](./mock/commerce/README.md)
- [@integrations/mock-cms](./mock/cms/README.md)
- [@integrations/mock-auth](./mock/auth/README.md)
- [@integrations/mock-psp](./mock/psp/README.md)
- [@integrations/mock-bot-protection](./mock/bot-protection/README.md)

## License

OSL-3.0 — see [root LICENSE](../LICENSE).
