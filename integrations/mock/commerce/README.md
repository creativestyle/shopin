# @integrations/mock-commerce

NestJS module that provides the mock commerce of the SHOPin storefront accelerator: catalog, product search, navigation, cart, customers and orders, with in-memory/faker data. Used for local development, demos and testing (no account needed).

## Overview

Implements the commerce port, like `@integrations/commercetools-commerce`. Its product search also serves the shop's search when no search integration is configured. Customers and sessions live in `@integrations/mock-core`, shared with `@integrations/mock-auth`; at sign-in the guest's carts and orders move to the customer through `onSignIn` there.

A search term starting with `zzz` finds nothing, so tests can reach the empty search state.

One product, `e2e-product-in-two-categories`, is listed first on two category pages, `e2e-category-a` and `e2e-category-b` (`PRODUCT_IN_TWO_CATEGORIES`), so tests can reach a product with two categories.

The store assortment (store = language) is `STORE_ASSORTMENT` in `src/generators/shopin-store-assortment.ts`: the de-DE store has an active exclusion Product Selection that hides `e2e-product-outside-assortment` (Electronic Steel Bike) and variant 2 of `e2e-product-with-excluded-variant` (Ergonomic Marble Pizza); the en-US store sells both. Both are listed first on `e2e-store-assortment` and found by a search for their name. In de-DE the first is missing from listings, search and suggestions, its product page is not found and adding it to the cart answers 400; the variant is missing from the product page and the cart refuses it. The rules (`isInStoreAssortment`, `@core/contracts/product/store-assortment`) follow commercetools.

Category pages sort by price (the price shown, discounted where there is one) and by name; the other sort options keep the generated order.

## Service Provider

`MockServiceProviderImpl` (token `MOCK_SERVICE_PROVIDER`) implements `Port<'commerce'>` from `@core/integration-kit`.

## Usage

This module is used by the BFF (Backend for Frontend) when the shop config (`config/shop/shopin.config.ts`) chooses it: `npm run setup` wires its `integration` export into `config/shop/src/integrations.generated.ts`.

## Integration

The shop config (`config/shop/shopin.config.ts`) chooses it for its category; `npm run setup` then wires its `integration` export into the BFF's wiring (`config/shop/src/integrations.generated.ts`).

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
