# Extension points

What code outside SHOPin's own packages builds on: an integration package, a fork's own features, the shop config.
Everything else is internal and may change in any release without notice.

## The list

| Extension point                                   | Where                                                                                                                                                                                                                                                                                                                                                                                                 | Used by                       |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| The contracts: Zod schemas and service interfaces | [`core/contracts`](../core/contracts) (`@core/contracts/*`), the services in `core/contracts/src/core/data-source-interfaces.ts`                                                                                                                                                                                                                                                                      | integrations, BFF, storefront |
| The kit's author API                              | [`core/integration-kit/src/index.ts`](../core/integration-kit/src/index.ts) (`@core/integration-kit`): `CATEGORIES`, `defineIntegration`, `IntegrationDescriptor`, `IntegrationPackage`, `Port`, `PortServices`, `PortErrorKind`, `ClassifyError`, `ImageSource`, `ImageLoader`, `matchesImageHost`, `CmsPreview`, `CmsPreviewEntry`, `ShopConfig`, `retryingFetch`, `retryAfterMs`, `mergeGuestCart` | integrations, the shop config |
| The contract suite                                | [`core/integration-kit/src/testing.ts`](../core/integration-kit/src/testing.ts) (`@core/integration-kit/testing`): `commerceContract`, `hungCallContract` (a call to a platform that never answers ends at its timeout), `paymentContract`, `botProtectionContract`                                                                                                                                   | integrations' own tests       |
| The descriptor                                    | `src/descriptor.ts` in each integration: category, name, description, `env`, `secrets`, `mock`, `options`, `requires`                                                                                                                                                                                                                                                                                 | setup, the BFF, the demo      |
| A package's entries                               | `exports` in its `package.json`: `.` (its `integration`), `./images`, `./preview` (CMS), `./page` (psp)                                                                                                                                                                                                                                                                                               | setup, the storefront         |
| What the BFF provides an integration              | Nest providers under the tokens in [`config/constants`](../config/constants) (`LANGUAGE_TOKEN` comes from `@core/i18n`): the request's language, access token, the commerce session's owner; the environment through `ConfigService`                                                                                                                                                                  | integrations                  |
| The shop config                                   | [`config/shop/shopin.config.ts`](../config/shop/shopin.config.ts), `npm run setup`, `npm run use`, `npm run config:check`; its keys: [The shop config](shop-config.md)                                                                                                                                                                                                                                | every shop                    |

Not extension points: the kit's `/core` entry (setup, the BFF, the storefront and the demo only; an integration
importing it fails the lint and the type check), the files setup writes (`*.generated.ts`), BFF and storefront
internals.

## Images

The storefront server never resizes a remote image: `images.remotePatterns` in `apps/presentation/next.config.ts`
stays empty, and Next's optimizer serves local assets only. Every `<Image>` takes `{...imageProps(src)}`
(`apps/presentation/lib/image-loader.ts`; the lint rule in `apps/presentation/eslint.config.mjs` requires it), which
picks, in this order:

1. **The integration's loader.** An integration that serves images exports `images: ImageSource[]` from its
   `./images` entry: `hosts` (a subdomain of one matches too, `matchesImageHost`) and a `loader` that returns the URL
   of `src` at `width` from the host's own image service. The entry is pure (no Nest, SDK or secret): client
   components bundle it. Setup writes the configured integrations' sources into `apps/presentation/lib/images.generated.ts`.
   commercetools declares `commercetools.com`, so every region's and cloud's image CDN gets its size suffixes;
   Contentful declares `images.ctfassets.net`.
2. **The shop's image CDN**, for an `https://` image whose host is exactly one of the allowed source hosts:
   - `NEXT_PUBLIC_IMAGE_CDN_URL`: the CDN URL with `{width}` and `{url}` (the source URL as given), once each, `{url}`
     last, not in a query or fragment, e.g.
     Cloudinary fetch `https://res.cloudinary.com/<cloud>/image/fetch/w_{width}/{url}` or Cloudflare Image Resizing
     `https://<zone>/cdn-cgi/image/width={width}/{url}`.
   - `NEXT_PUBLIC_IMAGE_CDN_HOSTS`: the allowed source hosts, comma-separated, exact names (no scheme, port, path or
     wildcard; a subdomain is not allowed by its parent, since on shared storage it belongs to anyone).
   - Both or neither: a malformed setting stops `next dev` and `next build` with the variable named. Both are
     public and inlined at build, so a change needs a rebuild.
   - **Required at the CDN as well:** the allow-list only keeps the storefront from asking for other images. Restrict
     the CDN to the same hosts (Cloudinary: _Allowed fetch domains_ under Security; Cloudflare: _Resize images from
     any origin_ off), or anyone can use it to resize any image on the web at the shop's cost.
   - An image the CDN fails to deliver is loaded once from its original URL, unresized; if that fails too, its alt text
     shows. The storefront server is not involved. A CDN that hangs or answers 200 with a placeholder gets no fallback,
     and in a full outage the source host serves the full-size files.
3. **Unoptimised:** any other remote image loads as given, one size, no `srcset`. That includes the commercetools sample
   data's images on `storage.googleapis.com`: every public Google Cloud Storage bucket shares that host, so allowing
   it would let the CDN resize any bucket's images. They stay unoptimised (served as they are).

## The contracts stay one package

`@core/contracts` is one package for every category, and it stays one. An integration declares it once and imports
the paths it needs (`@core/contracts/cart/cart`); splitting it per category would make every cross-category type
(a cart's product, an order's address) a dependency between packages.

## Bot protection

A vendor package `integrations/<vendor>/bot-protection` implements one method, `verify(token, action)`
(`BotProtectionService` in `@core/contracts/auth/bot-protection`). `true` promises that the token was issued for that
action, is fresh and was never accepted before; where the vendor's answer names no action, use a key per action. When the
vendor cannot answer it throws, never `false`; `classifyError` turns that into a 502, 503 or 504. A score threshold
stays inside the package. `botProtectionContract` checks it.

## Deprecation policy

- **Changing an extension point is a breaking change.** Adding an optional field to a contract, or a new optional
  descriptor field, is not.
- **Inside this repository a change migrates every use in the same change.** No `@deprecated` alias and no second
  name is kept: the integrations here are updated together with the extension point.
- **Outside it, the release notes name the change.** Each release that changes an extension point lists it under
  _Extension points_ in its notes (the GitHub release of that version): what changed, why, and the steps to move an
  integration or a fork over. The pull request that makes the change carries the same section, so the notes are
  written from it.
- **There is no automated check of the list.** The boundary lint and the type check catch an integration that uses
  something internal; whether a change to this list is breaking is decided in review.
