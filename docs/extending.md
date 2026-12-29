# Extending SHOPin

```
Storefront (apps/presentation) → BFF (apps/bff) → integration packages (integrations/) → platforms
                                        ↑
                          @core/contracts (Zod schemas + service interfaces)
```

The storefront talks only to the BFF. The BFF serves each category (`commerce`, `search`, `cms`, `psp`, `auth`;
`CATEGORIES` in `@core/integration-kit`) from the integration the shop config names. Integrations fetch from their
platform and map the answers to the contracts' types; nothing outside `integrations/` knows which platform serves.

## Where your change goes

| You want to                                  | Change                                                                                                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Use another platform for a category          | The category's line in `config/shop/shopin.config.ts` (`npm run use <category> <integration>`), then `npm run setup`                                                     |
| Connect a platform SHOPin has no package for | A new package `integrations/<vendor>/<category>`: [Adding a commerce platform](adding-a-commerce-platform.md) shows commerce, the other categories follow the same steps |
| Change how one platform is mapped            | Its package in `integrations/<vendor>/<category>`; code its parts share goes into `integrations/<vendor>/core`                                                           |
| Add a field the storefront shows             | The contract first (`core/contracts`, optional unless every integration can fill it), then each integration's mapping, then the storefront                               |
| Add a page or a feature to the storefront    | `apps/presentation/features/<feature>` (see [apps/presentation/README.md](../apps/presentation/README.md)); data only through the BFF                                    |
| Add an endpoint                              | A BFF module (controller → service → the category's port), and a method on the port's service interface in `core/contracts` when a platform must answer it               |
| Change returns: on or off, window, cost      | `returns` in `config/shop/shopin.config.ts` (window in days after a delivery, cost per currency in minor units, 0 = free), then `npm run setup`                          |
| Run without the demo                         | Delete `demo/` and its two `@source` lines in `apps/presentation/app/globals.css`, then `npm run setup` ([demo/README.md](../demo/README.md))                            |

## The rules that hold it together

- **Boundaries** — an integration imports only its own files, its vendor's `core`, the kit's author API and the
  packages it declares, and never reads `process`; code outside `integrations/` imports no integration and names no
  vendor. `npm run lint:boundaries` enforces it with no exceptions: [integrations/README.md](../integrations/README.md#boundaries).
- **Setup owns the wiring** — `npm run setup` writes the workspaces, the apps' dependencies, the `*.generated.ts`
  files and `SETUP-NOTES.md` from the shop config. In a terminal it also creates or completes `.env`; without one it
  only lists what is missing. `npm run config:check` fails when the committed tree is not what the config asks for;
  CI runs it.
- **Contracts first** — a new or changed shape goes into `core/contracts` before an integration or the storefront
  uses it. See [Extension points](extension-points.md) for what counts as a breaking change.
- **CI runs every config** — every pull request runs the shop config, the demo config and a tree without the demo;
  pushes to `main`, and every pull request that changes a file outside `docs/` and the `*.md` files,
  also switch to every integration and remove every package and vendor in turn
  (`.github/workflows/integrations.yml`, legs from `scripts/ci-matrix.mjs`). Its final check, `Integrations result`,
  is the check to require on `main`: it fails when a leg failed or was cancelled, and passes when none had to run.
