# Extension points

What code outside SHOPin's own packages builds on: an integration package, a fork's own features, the shop config.
Everything else is internal and may change in any release without notice.

## The list

| Extension point                                   | Where                                                                                                                                                                                                                                                                                                                                                           | Used by                       |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| The contracts: Zod schemas and service interfaces | [`core/contracts`](../core/contracts) (`@core/contracts/*`), the services in `core/contracts/src/core/data-source-interfaces.ts`                                                                                                                                                                                                                                | integrations, BFF, storefront |
| The kit's author API                              | [`core/integration-kit/src/index.ts`](../core/integration-kit/src/index.ts) (`@core/integration-kit`): `CATEGORIES`, `defineIntegration`, `IntegrationDescriptor`, `IntegrationPackage`, `Port`, `PortServices`, `PortErrorKind`, `ClassifyError`, `ImageSource`, `ImageLoader`, `CmsPreview`, `CmsPreviewEntry`, `ShopConfig`, `retryingFetch`, `retryAfterMs` | integrations, the shop config |
| The contract suite                                | [`core/integration-kit/src/testing.ts`](../core/integration-kit/src/testing.ts) (`@core/integration-kit/testing`): `commerceContract`                                                                                                                                                                                                                           | integrations' own tests       |
| The descriptor                                    | `src/descriptor.ts` in each integration: category, name, description, `env`, `options`, `requires`                                                                                                                                                                                                                                                              | setup, the BFF, the demo      |
| A package's entries                               | `exports` in its `package.json`: `.` (its `integration`), `./images`, `./preview` (CMS), `./page` (psp)                                                                                                                                                                                                                                                         | setup, the storefront         |
| What the BFF provides an integration              | Nest providers under the tokens in [`config/constants`](../config/constants) (`LANGUAGE_TOKEN` comes from `@core/i18n`): the request's language, access token, the commerce session's owner; the environment through `ConfigService`                                                                                                                            | integrations                  |
| The shop config                                   | [`config/shop/shopin.config.ts`](../config/shop/shopin.config.ts), `npm run setup`, `npm run use`, `npm run config:check`                                                                                                                                                                                                                                       | every shop                    |

Not extension points: the kit's `/core` entry (setup, the BFF, the storefront and the demo only; an integration
importing it fails the lint and the type check), the files setup writes (`*.generated.ts`), BFF and storefront
internals.

## The contracts stay one package

`@core/contracts` is one package for every category, and it stays one. An integration declares it once and imports
the paths it needs (`@core/contracts/cart/cart`); splitting it per category would make every cross-category type
(a cart's product, an order's address) a dependency between packages.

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
