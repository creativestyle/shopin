# @apps/bff

NestJS Backend for Frontend (BFF) for the SHOPin storefront accelerator. Exposes a unified REST API for products, cart, checkout, auth, content, and navigation; routes each category's requests to the [integration](../../integrations) the shop config names.

## Overview

The BFF sits between the Next.js storefront and e-commerce/CMS back ends. It provides a single, consistent API whichever integration serves the data.

## Architecture

### Core Components

- **DataSourceModule**: Manages data source selection and routing

### Integrations

The BFF serves each category (commerce, search, cms, psp, auth) from the integration the shop config chooses
(`config/shop/shopin.config.ts`). Implementations live in **[integrations](../../integrations)** (see the
[integrations README](../../integrations/README.md)).

#### How it works

- `npm run setup` writes [`config/shop/src/integrations.generated.ts`](../../config/shop/src/integrations.generated.ts)
  (package `@config/shop`): the config, and the `integration` export (descriptor, Nest module, port token) of each
  configured package. It is the only file that imports integration packages; the BFF reads it through `@config/shop`.
- [`src/shop/shop.ts`](src/shop/shop.ts) checks that config against the installed descriptors once, at start
  (`SHOP_INTEGRATIONS`); a config changed without running setup stops the BFF with the fix, and so does a required
  variable (a descriptor's `env`) unset or empty, by name — a demo leaves that integration out instead.
  With `NODE_ENV=production` the demo or a mock integration stops it too, unless the config sets
  `allowDemoInProduction` ([docs/shop-config.md](../../docs/shop-config.md#production)).
  [`src/shop/shop-env.ts`](src/shop/shop-env.ts) loads the root `.env` before that check; the environment wins.
- [`DataSourceModule`](src/data-source/data-source.module.ts) imports the configured modules and builds
  [`DataSourceFactory`](src/data-source/data-source.factory.ts) from their ports. Feature services keep calling
  `getServices()` / `getAuthServices()`; each category comes from its integration's port. At start it runs each
  integration's `credentialsCheck` (a singleton provider, run once while the BFF starts); a category whose platform rejected them answers 503 (`<category>-unavailable`) and is
  listed under `unavailable` in `GET /bff/capabilities`.
- No search integration: search is the commerce integration's own product search through
  [`CommerceSearchAdapter`](src/shop/commerce-search.adapter.ts).
- A category the config leaves out mounts no routes ([`app.module.ts`](src/app.module.ts): auth, payment, content).
- The product route's gallery (`product.gallery.media`) is the commerce integration's media, then the media the CMS
  links to the product (`productMediaService`, by the product's id) in the CMS's order. An item of a type the
  contract does not know is left out and logged. Without a CMS, or with one that links no media, the gallery is the
  commerce's; a CMS read that fails is logged and leaves it so too
  ([`product.service.ts`](src/features/product/product.service.ts)).

Tests: `npm test` runs Jest and then `test:boot`, which builds the BFF and boots it on the committed config
([`test/modes.test.mjs`](test/modes.test.mjs)).

## Environment Variables

The BFF reads env from the **repo root `.env`**. Variables used by the BFF itself:

- **`FRONTEND_URL`** – CORS origin for the frontend
- **`LOG_LEVEL`**, **`LOG_PRETTY_PRINT`** – Logging (via `@core/logger-config`)
- **`BFF_ERROR_DETAILS`** – When `true`, 5xx responses carry `layer` and the error message (`detail`); off when unset. For local debugging only, never in production: the message can include upstream error text
- **`BFF_RATE_LIMIT_*`** – Rate limiting (optional)
- **`BFF_INTERNAL_SECRET`** – Shared secret for the presentation server's per-shopper calls (checkout guard, and the session check on every account, sign-in and sign-up page view); requests carrying it skip rate limiting. Set the same value for **both** the presentation and BFF apps; when unset, those calls are rate-limited by the Next.js server's IP and share one bucket, and once it runs out the account and auth pages fall back to the client-side guard
- **`JWT_ENCRYPTION_KEY`**, **`JWT_SIGNING_KEY`** – Token encryption/signing (the signing key also seeds the hash of IP and user agent in auth logs)
- **`CSRF_TOKEN_ENCRYPTION_KEY`**, **`CSRF_TOKEN_SIGNING_KEY`** – CSRF token handling
- **`MAINTENANCE_MODE`** – `true`: `POST /bff/payment/initiate` answers 503; return and notify still settle payments started before. Read at start; another value than true, false or empty stops the BFF
- **`NEXT_DRAFT_MODE_SECRET`** – CMS draft/preview (only when the configured CMS has a preview)

Each integration declares the variables it reads in its `src/descriptor.ts`; `npm run setup` lists the names missing from
`.env`. For the full list and descriptions, see [root `.env.example`](../../.env.example) and the [root README – Installation](../../README.md#installation).

## License

OSL-3.0 — see [root LICENSE](../../LICENSE).
