# @integrations/commercetools-bootstrap

Sets up an empty commercetools project for SHOPin from the snapshot in [`snapshot/`](./snapshot): the stores of the shop config with their languages, countries and distribution channels, the tax category, the shipping zones and methods, and the product and custom types SHOPin reads. It loads no categories or products. A tooling package: no category, no descriptor; setup installs it with any commercetools integration.

```sh
npm run bootstrap -w @integrations/commercetools-bootstrap
```

It reads the repo-root `.env`: `COMMERCETOOLS_PROJECT_KEY`, `COMMERCETOOLS_API_URL`, `COMMERCETOOLS_AUTH_URL`, and the stores from the shop config's `storeKeys` or `COMMERCETOOLS_STORE_KEYS` (as the BFF does). The shop config's commerce must be commercetools (`npm run use commerce commercetools`).

## What a run does

1. **Admin API client.** At a terminal it asks for an admin API client's id and secret (the secret is not shown) and keeps them in memory only. Without a terminal (no TTY, `CI` set, or `--yes`) it reads `COMMERCETOOLS_ADMIN_CLIENT_ID` and `COMMERCETOOLS_ADMIN_CLIENT_SECRET` from the environment (the shell or the CI secret store; keep them out of `.env`), never from flags. With no admin client it writes with `.env`'s `COMMERCETOOLS_CLIENT_ID`/`_SECRET` and skips step 5, naming the two variables.
2. **Scopes.** Before any request to the project it checks the writing client's token for `manage_channels`, `manage_types`, `manage_product_types`, `manage_tax_categories`, `manage_zones`, `manage_shipping_methods`, `manage_stores`, `manage_project_settings`, `view_categories` and `view_products` (`manage_project` covers these), and `manage_api_clients` when it will create a client (`manage_project` does not cover that one). A missing scope stops the run with its name. Give the missing scopes to an admin or temporary API client, never to the shop's own: the BFF needs none of them. `COMMERCETOOLS_API_URL` and `COMMERCETOOLS_AUTH_URL` must be https.
3. **Refusal.** It reads every store, channel, tax category, shipping method, type, product type, category and product (zones are not checked). One whose key is not in the snapshot, or that has no key, stops the run before any write: it names each and says to start from an empty project. No flag overrides this. A project this command set up holds only snapshot keys and passes. A zone of another setup that covers US or DE must be removed first: commercetools refuses a second zone for the same country, and the run stops on that create, quoting commercetools' answer. It also stops before any write when the project settings lack a language, country or currency the stores and shipping rates use (Merchant Center, Settings > Project settings), when `COMMERCETOOLS_PROJECT_KEY` is not the API client's project, and when `.env` holds `COMMERCETOOLS_ADMIN_CLIENT_ID` or `_SECRET`.
4. **Create only.** It creates, in order, each snapshot resource whose key is not there yet. It never updates or deletes anything: a second run sends no write and every version stays as it was; a run stopped halfway is finished by the next one.
5. **The shop's API client.** With an admin client, and when `.env` holds no `COMMERCETOOLS_CLIENT_ID`/`_SECRET` yet, it creates the API client `shopin-storefront` with exactly the scopes the shop needs (the commerce README's "API client scopes"; the outside-sign-in ones when the shop config's auth is missing or other than `commercetools`) and writes only its id and secret to `.env`, keeping every other line, and makes `.env` readable by its owner only (0600). When `.env` already holds a client, it is kept and no client is created.
6. **Product Search indexing.** When it is off, it switches it on (project update `changeProductSearchIndexingEnabled`, mode `ProductsSearch`), then reads the project every 10 s and reports `Product Search indexing finished.` once the status is `Activated`. After 10 minutes it stops waiting and says the Merchant Center shows when it is done.
7. When it created anything, it says to restart a running BFF: the BFF reads the API client and the product types once, at start. It ends by saying how to delete the admin API client: Merchant Center, Settings > Developer settings, select it, click the delete icon and confirm.

Exit code 0 when done (also when indexing is still running), 1 when it stopped; the reason is printed.

## Snapshot

One JSON file per kind, commercetools drafts that reference each other by key. The command reads each kind with one paged query and creates with plain `POST`s through `fetch` (types from `@commercetools/platform-sdk`); it needs no SDK client builder for that, and its tests fake the project at the `fetch` level.

| File                    | Holds                                                                                                                                                                                          | Read by (commerce package)                                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `stores.json`           | `us-store` (en-US, US), `eu-store` (de-DE, DE), each with its channel                                                                                                                          | `src/config/stores.ts`; languages and currencies `config/locales.json`                                                |
| `channels.json`         | `us-distribution`, `eu-distribution` (product distribution)                                                                                                                                    | prices by the store's distribution channel, `src/config/stores.ts`                                                    |
| `types.json`            | `shopin-cart` (cart), `shopin-shipping-method` (`deliveryTime`), `shopin-price` (`recommendedRetailPrice`), `shopin-customer` (`blocked`: the customer is signed out, see the commerce README) | `src/cart-fields.ts`, `src/schemas/shipping-method-custom.ts`, `src/mappers/price.ts`, `src/helpers/read-customer.ts` |
| `product-types.json`    | `shopin-product`: `color`, `size`, `30_day_price_USD`, `30_day_price_EUR`                                                                                                                      | `src/mappers/cart.ts` (line item attributes), `src/mappers/price.ts` (30-day price)                                   |
| `tax-categories.json`   | `shopin-standard`: US 0 %, DE 19 % included                                                                                                                                                    | shipping methods                                                                                                      |
| `zones.json`            | `shopin-us`, `shopin-de`                                                                                                                                                                       | shipping methods                                                                                                      |
| `shipping-methods.json` | `shopin-standard` (default) and `shopin-express`, USD and EUR rates                                                                                                                            | the cart's shipping methods, `src/mappers/shipping-method.ts`                                                         |

Only `us-store` and `eu-store` can be set up: a shop config naming another store stops the run. The sample catalog (categories, products, prices, stock) is not part of this command.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
