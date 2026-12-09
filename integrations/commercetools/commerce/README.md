# @integrations/commercetools-commerce

NestJS module that integrates [Commercetools](https://commercetools.com/) with the SHOPin storefront accelerator. Implements product catalog, cart, checkout, navigation, and customer services against the Commercetools API.

## Overview

This module implements the commerce port (`Port<'commerce'>` from `@core/integration-kit`): product, search, cart, order, customer and navigation requests go through it when the shop config chooses commercetools for commerce.

## Environment Variables

Env are set in the **repo root `.env`**. See [root `.env.example`](../../../.env.example) for descriptions. This module uses: `COMMERCETOOLS_CLIENT_ID`, `COMMERCETOOLS_CLIENT_SECRET`, `COMMERCETOOLS_PROJECT_KEY`, `COMMERCETOOLS_API_URL`, `COMMERCETOOLS_AUTH_URL`, `COMMERCETOOLS_STORE_KEYS`.

## API client scopes

Create the API client in **Merchant Center → Settings → Developer settings → API clients** (its key becomes `COMMERCETOOLS_CLIENT_ID` and `COMMERCETOOLS_CLIENT_SECRET`). At start the BFF asks commercetools for the client's token: a rejected client makes commerce (and commercetools sign-in) unavailable, an accepted one has its scopes checked, and any it lacks are logged; `manage_project` covers all of them.

Every commercetools shop:

| Scopes                                                                                                               | Used for                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `view_published_products`, `manage_my_payments`, `manage_my_orders`, `manage_my_profile`, `manage_my_shopping_lists` | Customer and guest tokens (the client can only hand out scopes it holds)                                                 |
| `create_anonymous_token`                                                                                             | Guest tokens                                                                                                             |
| `view_categories`                                                                                                    | Categories                                                                                                               |
| `view_products`                                                                                                      | Product types, inventory                                                                                                 |
| `view_stores`                                                                                                        | Stores by key                                                                                                            |
| `view_product_selections`                                                                                            | The store's Product Selections, a product's assignments to them                                                          |
| `view_project_settings`                                                                                              | The project (countries, currencies, languages)                                                                           |
| `manage_customers`                                                                                                   | Sign-up, e-mail confirmation and password tokens, password reset, sign-in                                                |
| `view_customers`                                                                                                     | Customer lookup by e-mail                                                                                                |
| `manage_orders`, `manage_payments`, `view_payments`                                                                  | Each payment the shopper starts (its provider id), and the order and payment that paid it, when the provider confirms it |

Each payment the shopper starts is a commercetools Payment of the cart, by the provider's id (`interfaceId`), and stays there: the one that paid the order has a successful Charge or Authorization, one paid but not ordered a Refund in state `Initial` (refund due). Accepted risk: the shopper's token stays in the BFF's encrypted session, which sends no Payment updates through it; whoever got hold of one could, with `manage_my_payments`, add transactions to or delete that shopper's own Payments, affecting only their own cart, while the shop still orders only what the provider confirms.

Only when the shop can serve a request without commercetools' own sign-in (an outside sign-in provider, or no sign-in at all), since commerce then acts for the shopper through the project API:

| Scopes                                   | Used for                    |
| ---------------------------------------- | --------------------------- |
| `manage_shopping_lists`                  | Wishlists                   |
| `view_shipping_methods` or `view_orders` | Shipping methods for a cart |

Only when `cartFields.writable` names a field (see [Cart fields](#cart-fields)):

| Scopes       | Used for                                         |
| ------------ | ------------------------------------------------ |
| `view_types` | The cart Type's id, to tell it from another Type |

Scopes count literally: commercetools advises not to rely on one scope implying another.

## Configuring stores and shipping destinations

Each storefront language ([`config/locales.json`](../../../config/locales.json)) is served by one commercetools **Store**. Give the store key per language in the shop config's `storeKeys` option; `npm run use demo` writes the demo project's stores:

```ts
// config/shop/shopin.config.ts
commerce: { use: "commercetools", options: { storeKeys: { "en-US": "us-store", "de-DE": "eu-store" } } },
```

A server can set its own stores in `COMMERCETOOLS_STORE_KEYS` (`en-US:us-store,de-DE:eu-store`, in `.env` or the environment); `storeKeys` wins for the languages it names. Setup and `npm run use` refuse commercetools commerce with neither, and a language with neither stops the BFF at start, naming both; a key that names no Store fails each add to cart with a 500, and the BFF log names the key and the language. `npm run use` rewrites a choice with options when it is on one line; a choice written over several lines is edited by hand.

**Channels** are read from the store, not configured here. When the store has a distribution channel, product prices (product page, search, category listings, wishlist) and the lines added to the cart are priced by it; with several, the first is used and the BFF logs which. Stock stays summed over all supply channels. The BFF reads each store again after 5 minutes, so a Store channel change needs no restart; pages the storefront caches show it once they revalidate. A store that cannot be read is logged and read again on the next request; meanwhile the store read before is used. When there is none, or the store no longer exists (404), prices are selected without a channel and adding to the cart fails rather than add a line without its channel.

**Assortment** follows the store's Product Selections, read with the store (so a change shows within 5 minutes, in search once commercetools has indexed it). A store without selections, or with only inactive exclusion ones, offers the whole catalog; one whose selections are all inactive, an inclusion one among them, offers nothing. Otherwise category listings, search and suggestions ask Product Search for the store's products only (the `stores` field), a product the store does not offer answers 404 on its page and shows only the variants its selections offer, and adding it (or a variant the store does not offer) to the cart is refused with a 400; added without a variant, a product gets its first offered one. Listing and search cards do not read variant selections: under a variant-level selection a card still shows the master variant's price and counts every variant. A store that cannot be read keeps its assortment from the read before; until it was read once, listings, search, suggestions, the product page and add to cart fail with a 5xx (502, or 500 when the store key names no store) rather than show the whole catalog or a 404.

**When adding a new locale**, also create (or designate) a matching Store in the Merchant Center with the correct languages configured, then add its key to `storeKeys` or `COMMERCETOOLS_STORE_KEYS`.

**Shipping-country dropdown** — the address form in checkout reads the store's `countries` list directly from the commercetools Store resource. To control which countries appear in the dropdown:

1. Open **Merchant Center → Settings → Stores → <your store>**.
2. Under **Countries**, add every ISO 3166-1 alpha-2 code you want to ship to (e.g. `DE`, `AT`, `CH`).
3. Save. No restart is needed: the BFF reads each Store again after 5 minutes, and the storefront keeps the store config for up to `STORE_CONFIG_REVALIDATE_SECONDS` (an hour), so the dropdown shows the change within about an hour.

If a Store has **no countries configured** or the Store fetch fails, the storefront logs a warning and `shippingCountries` is `[]` — the shipping country dropdown in checkout will be empty. Likewise, if the commercetools project fetch fails or returns no countries, `projectCountries` is `[]` and billing address forms and customer account address management will render with an empty country dropdown. A sensible fallback varies per project; callers that need a guaranteed non-empty list should pass an explicit `countries` prop to `AddressForm`.

## Shipping method delivery time

The delivery estimate shown next to each option in the checkout delivery step, on the order confirmation page and in the account's last-order summary comes from a custom field on the shipping method. Commercetools has no built-in field for it, so the project needs this custom Type:

| Setting          | Value                                                  |
| ---------------- | ------------------------------------------------------ |
| Resource type id | `shipping-method`                                      |
| Field name       | `deliveryTime` (`SHIPPING_METHOD_DELIVERY_TIME_FIELD`) |
| Field type       | `LocalizedString`                                      |

Create the Type in **Merchant Center → Settings → Project settings → Custom Types** (or through the API), then set a value per language on each shipping method under **Settings → Project settings → Shipping methods**, e.g. `en-US: "2-3 business days"`, `de-DE: "2-3 Werktage"`. The storefront puts the value after a label ("Delivery in {time}" in English, "Lieferzeit: {time}" in German), so enter only the time span.

Without the Type, or for a method without a value, no delivery time is shown and everything else works as before. A field with a different type (e.g. a plain `String`) is ignored rather than failing the cart or order request.

## Cart fields

Fields of your own on the cart live in a custom Type with key `shopin-cart` (`CART_TYPE_KEY` in `src/cart-fields.ts`), resource type id `order` (carts and orders share it). Name a field of that Type in `cartFields.writable` to let the shopper set it through `PUT /bff/cart/fields`; the BFF refuses any other name. Add fields the shopper only reads in `cartFields.read`, from any part of the commercetools cart. Values are strings (up to 500 characters), numbers or booleans. The first field set on a cart without a custom Type sets `shopin-cart` on it; a cart that already carries another Type (e.g. an extension's) is refused rather than overwritten. Names follow `^[a-z][A-Za-z0-9]{0,39}$`, at most 20 fields; a field `read` returns outside these limits is left out of the cart.

A writable name must not also be a field of another Type a cart can carry: the cart is read by field name, not by Type (shopper tokens cannot expand it), so that Type's value would show as the shopper's.

### Cart contract against your project

`npm run test:contract -w @integrations/commercetools-commerce` runs the cart port contract (discount codes, cart fields) and the paid-order port contract (payment attempts, orders) against the project, with the `COMMERCETOOLS_*` variables of `.env` exported and:

- the `shopin-cart` Type with a `giftMessage` field of type `String`, and `view_types` on the API client
- a published product whose master variant has a price in the currency of the shop's default language, for every customer (the first one found is used)
- `manage_cart_discounts` and `manage_discount_codes`: the run creates two discount codes that stack, and deletes them and their cart discounts when it ends. Give the run an API client of its own with these scopes, exporting its id and secret as `COMMERCETOOLS_CLIENT_ID` and `COMMERCETOOLS_CLIENT_SECRET` for the run only; never add them to the client the BFF uses, whose secret would then create discounts
- `manage_orders`, `manage_payments` and `view_payments`, as for the BFF: the paid-order contract starts payments, orders carts and marks refunds (not checked up front: a missing one fails its tests with 403)

What else the project lacks is named in one error before any test runs. The guests are served through the project API (as for a sign-in outside commercetools), so a commercetools sign-in's own `me()` adding a Payment the project API made is not covered. Each test makes a guest cart of its own, which is left in the project, as are the paid-order contract's orders and Payments. A run that is killed leaves its cart discounts behind, expiring an hour after the run: their keys start with `shopin-contract-` and they are safe to delete.

### Store assortment through the BFF routes

`npm run test:routes -w @integrations/commercetools-commerce` starts the built BFF (`nest build` in `apps/bff`) over a local fake commercetools project and checks listing, search, suggestions, product page and add to cart for stores with and without Product Selections. It reaches no project: the BFF gets only the fake's `COMMERCETOOLS_*` values and no other vendor's variables. It skips itself, saying why, unless the shop config serves commerce from commercetools, search from commerce, and every other category from commercetools or the mock.

## Service Provider

The module includes `CommercetoolsServiceProvider` that implements the `DataSourceServiceProvider` interface, providing access to all Commercetools services through a unified interface.

## Usage

This module is used by the BFF (Backend for Frontend) when the shop config (`config/shop/shopin.config.ts`) chooses it: `npm run setup` wires its `integration` export into `config/shop/src/integrations.generated.ts`.

## Integration

The shop config (`config/shop/shopin.config.ts`) chooses it for its category; `npm run setup` then wires its `integration` export into the BFF's wiring (`config/shop/src/integrations.generated.ts`).

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
