# @apps/bff

NestJS Backend for Frontend (BFF) for the SHOPin storefront accelerator. Exposes a unified REST API for products, cart, checkout, auth, content, and navigation; routes requests to [integrations](../../integrations) (e.g. commercetools, Contentful, mock) chosen per category in `config/shop/shopin.config.ts`.

## Overview

The BFF sits between the Next.js storefront and e-commerce/CMS back ends. It provides a single, consistent API regardless of which provider serves each category.

## Architecture

- **Ports** (`src/data-source/ports.module.ts`): at start-up the BFF reads `config/shop/shopin.config.ts`, reads the
  variables every chosen port declares (one error lists every missing one), builds a Nest module around each port
  and two injectables: `Services` (every service of the serving ports) and `ServingPorts` (from the kit: the
  serving port per category and per shop kind, for identity, customer lookups, guest session, enrichers and the
  shop's own features). Integrations nobody chose are never loaded.
- **Features** follow controller (routes, Zod validation with `ZodBody`) → service → `Services`
  (`this.services.productService.getProduct(…)`). Each controller declares the categories it reads with
  `@Reads('commerce', …)` (from `@core/integration-kit`); a feature is mounted only when they are served, and a
  controller without `@Reads` stops the boot. The shop's own feature modules (`features` in shopin.config.ts) are
  mounted the same way, after SHOPin's. A field the shopper sets needs no
  route of the shop's: `PUT /bff/cart/fields` takes the fields of `contracts.cart` the shop lists in `cartFields`
  (none by default) and hands them to the commerce port's `setCartFields` with the cart of the sealed cookie
  ([a field the shopper sets](../../docs/extending.md#a-field-the-shopper-sets)).
- **Sessions** (`src/common/session/`): the encrypted session cookie (SameSite=Strict) holds the identity and its
  customer links; the identity is re-checked with the auth port every 5 minutes, the session dies after 30 idle
  days, and logout and password change revoke it server-side. The
  revocations live in `BFF_SESSION_REVOCATIONS_FILE`; several BFF instances share that file on shared storage: each
  reads it again when it changed (at most one `stat` a second) and writes under an exclusive lock file after merging
  it (a lock left by a dead instance is taken over by one instance only, by an atomic rename).
- **Cart, wishlist and guest-order cookies** hold the platform's id sealed with the session's keys (encrypted and
  signed, named for their cookie, expiring with it; a customer's also names the customer). A planted, altered,
  expired or foreign value reads as no cart. A guest reads only the order it placed in this browser, for an hour.
- **Sign-in and the cart**: the customer's active cart wins; without one the guest cart is kept, through the
  commerce port's `attachGuestCart` when it has one, and dropped when the platform refuses it.
- **Errors**: 501–504 reach the storefront as such with a generic message, anything unknown as 500
  ([errors a port throws](../../core/integration-kit/README.md#errors-a-port-throws)).
- `GET /bff/capabilities` reports the provider serving each category and kind and the categories no provider can
  serve.
- Mutating routes need the CSRF token: `GET /bff/csrf/token`, then send it as `X-CSRF-Token`.
- Routes are under `/bff`; Swagger is at `/api`.

Changes to an integration or to `@core/contracts` reach the BFF through their `dist`: run `npm run setup` (config
packages and everything they import) or `npx turbo run build --filter=<package>`; `npm run dev` restarts on them.

## Environment Variables

The BFF reads env from the **repo root `.env`**. Variables used by the BFF itself:

- **`FRONTEND_URL`** – the storefront's origin: CORS, sign-in callbacks, links to the storefront. Set it in
  production (a link back to the storefront, such as the payment return, fails without it); `http://localhost:3000`
  otherwise
- **`LOG_LEVEL`**, **`LOG_PRETTY_PRINT`** – Logging (via `@core/logger-config`)
- **`BFF_RATE_LIMIT_*`** – Rate limiting (optional)
- **`BFF_INTERNAL_SECRET`** – Shared secret for the presentation server's per-shopper calls (checkout guard, and the session check on every account, sign-in and sign-up page view); requests carrying it skip rate limiting. Set the same value for **both** the presentation and BFF apps; when unset, those calls are rate-limited by the Next.js server's IP and share one bucket, and once it runs out the account and auth pages fall back to the client-side guard
- **`BFF_SESSION_REVOCATIONS_FILE`** – where logouts and password changes are remembered (a path on persistent
  storage). Required in production. Several BFF instances use one file on shared storage (on Upsun a network
  storage mount); with NFS, keep attribute caching short (`actimeo`), since an instance sees another's revocation
  when its `stat` of the file changes (it looks at most once a second). The boot stops when the file's folder is
  not writable
- **`JWT_ENCRYPTION_KEY`**, **`JWT_SIGNING_KEY`** – Token encryption/signing
- **`CSRF_TOKEN_ENCRYPTION_KEY`**, **`CSRF_TOKEN_SIGNING_KEY`** – CSRF token handling
- **`NEXT_DRAFT_MODE_SECRET`** – signs preview (draft mode) tokens, shared with the storefront

Unlike the usual NestJS setup, Nest does not load `.env` (`ignoreEnvFile`); `src/common/env/env-file.ts` does. The
secrets (`JWT_*`, `CSRF_*`, `SESSION_*`, `NEXT_DRAFT_MODE_SECRET`) go to a core-only map that core code imports
(never through dependency injection); integration variables (`COMMERCETOOLS_*`, `CONTENTFUL_*`, `ALGOLIA_*`, …)
reach only the port that declares them, as its options. Neither stays in `process.env` or `ConfigService`, which
keeps them out of logs, child processes and accidental reads; it is not isolation from code in the same process (a
compromised dependency can still read `.env`). Prefer your platform's secret store where it offers one
([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)). Full list:
[root `.env.example`](../../.env.example).

## License

OSL-3.0 — see [root LICENSE](../../LICENSE).
