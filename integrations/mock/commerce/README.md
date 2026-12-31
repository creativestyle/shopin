# @integrations/mock-commerce

NestJS module that provides the mock commerce of the SHOPin storefront accelerator: catalog, product search, navigation, cart, customers and orders, with in-memory/faker data. Used for local development, demos and testing (no account needed).

## Overview

Implements the commerce port, like `@integrations/commercetools-commerce`. Its product search also serves the shop's search when no search integration is configured. Customers and sessions live in `@integrations/mock-core`, shared with `@integrations/mock-auth`; at sign-in the guest's carts and orders move to the customer through `onSignIn` there, a cart joining theirs by `mergeGuestCart`; at sign-up the account gets a copy of the guest's carts through `onSignUp`.

The mock answers 404 for a product or category slug it does not hold, and a product under the slug it was asked for. It keeps no list of its slugs but knows how it builds them (`src/generators/shopin-held-slugs.ts`), the same in every language and after a restart: a product is `<adjective>-<material>-<product>` in faker's words (`sleek-bamboo-chair`), a fixture named below (but not `e2e-discontinued-product`: its page answers 404, as commercetools does for a product it no longer sells), `e2e-regular-product`, `e2e-discounted-product` or a product id, which cart and order lines link by; a category is a link of the main navigation (`beauty-0`), a department (`beauty`), an adjective and a department (`sleek-beauty`), a fixture or `women`. A new fixture needs its slug in that file.

A search term starting with `zzz` finds nothing, so tests can reach the empty search state.

A few products carry search keywords per language, the way a merchant adds them to a product in the commerce platform's back office (`SEARCH_CATALOGUE`). The search finds them by the start of a word of their name or of one of their keywords in the request's language, never by a keyword of another language, and a term that finds one of them finds only these, in a fixed order. So a name and its keyword find the same products:

| Language | Name term | Keywords             | Products                                |
| -------- | --------- | -------------------- | --------------------------------------- |
| en-US    | `pants`   | `trousers`, `slacks` | `e2e-slim-fit-pants`, `e2e-cargo-pants` |
| de-DE    | `hose`    | `beinkleid`, `buxe`  | `e2e-slim-fit-pants`, `e2e-cargo-pants` |
| en-US    | `merino`  | `jumper`             | `e2e-merino-sweater`                    |
| de-DE    | `merino`  | `strickpullover`     | `e2e-merino-sweater`                    |

A catalogue product's page shows its catalogue name. Any other term gets products generated from it, their names containing the term.

One product, `e2e-product-in-two-categories`, is listed first on two category pages, `e2e-category-a` and `e2e-category-b` (`PRODUCT_IN_TWO_CATEGORIES`), so tests can reach a product with two categories.

Every product is still sold and tracks no stock, except two fixtures (`SHOPIN_STOCK` and the ids next to it), so tests can reorder an order holding lines the shop no longer sells: `e2e-discontinued-product` is no longer sold, and `e2e-limited-stock-product` has 5 of variant `1` and none of variant `2` (any other variant of it is gone). The mock cart checks neither, so an order can hold them. They stand for stock that ran out after the order.

Three products show stock on their page, per variant (`STOCK_PRODUCTS` in `src/generators/shopin-sale-status.ts`), and their sale status answers the same: `e2e-partly-sold-out` has 2 of its default variant and every other variant sold out, so one of its sizes is sold out in every combination; every variant of `e2e-sold-out` is sold out; `e2e-last-unit` has 1 of its default variant and every other sold out, for the E2E journey where two shoppers want the last unit (only it changes that stock, so it races no other test). The cart refuses to add more of one of their variants than its stock, counting what the cart holds (`InsufficientStockError` with the stock; a 400 with `reason: 'insufficientStock'` and `availableQuantity` on the cart route), and adds none. Read with inventory (the default), their cart lines carry that stock as `maxQuantity`, and ordering a paid cart that holds more of one of their variants than its stock is refused by the rule the BFF checks before payment (`linesAboveStock`), with an `UnprocessableEntityException` whose body is `orderOutOfStockResponse(lines)` (a 422 with `reason: 'outOfStock'` naming each such line with the stock; read them with `outOfStockLines` from `@core/contracts/order/order-out-of-stock`), deducting nothing. An order it places takes its lines off their variant's stock (`deductStock`), as commercetools does in ReserveOnOrder mode, so the next cart finds the last unit gone. The stock lives in the BFF process: a restart (the E2E suite's mock reset) or the stock hook below restores it. A product id starting with `zzz` is no product: its sale status is not sold, and the cart refuses it (`LineItemNotSoldError`), adding none of the lines of an update that holds it.

The store assortment (store = language) is `STORE_ASSORTMENT` in `src/generators/shopin-store-assortment.ts`: the de-DE store has an active exclusion Product Selection that hides `e2e-product-outside-assortment` (Electronic Steel Bike) and variant 2 of `e2e-product-with-excluded-variant` (Ergonomic Marble Pizza); the en-US store sells both. Both are listed first on `e2e-store-assortment` and found by a search for their name. In de-DE the first is missing from listings, search and suggestions, its product page is not found and the cart refuses it as no longer sold (400 on the cart route); the variant is missing from the product page and the cart refuses it. The rules (`isInStoreAssortment`, `@core/contracts/product/store-assortment`) follow commercetools. Its sale status (`getSaleStatus`) follows the same rules: outside the store's assortment, a product or variant is not sold.

Store-specific product data is `STORE_PRODUCT_DATA` in `src/generators/shopin-store-product-data.ts`; both products are listed first on `e2e-store-product-data`. The en-US store has a published tailoring of `e2e-tailored-product` (Commuter Bike US Edition): its product page shows the tailored name, description, gallery and meta title, and its card the tailored name and image; the de-DE store shows the product's own data. `e2e-store-priced-product` (Incredible Steel Ball) costs 129.00 USD in the en-US store and 99.00 EUR in the de-DE store, without a discount, on its product page, its card and its cart line. Every other cart line costs 10.00, apart from the quantity tiers below.

Every product page has two attribute groups (one with a yes/no attribute) and care instructions with a list, the same for all products, in English and German: `getMockProductContent` in `src/generators/shopin-product-content.ts`. Descriptions are one paragraph of the neutral rich text.

Prices per currency are `CURRENCY_PRICES` in `src/generators/shopin-currency-prices.ts`; its three products are the only ones listed on `e2e-currency-prices`, so its price range, price sort and sale filter are theirs (the commerce contract suite checks them there, in en-US and de-DE). In USD `e2e-currency-priced-lamp` costs 15.00, `e2e-currency-priced-chair` 49.00 reduced to 39.00 and `e2e-currency-priced-desk` 99.00; in EUR the lamp costs 129.00, the chair 45.00 and the desk 59.00 reduced to 19.00, a discount that moves it past the chair. So en-US ranges from 15.00 to 99.00, sorts lamp, chair, desk and has the chair on sale; de-DE ranges from 19.00 to 129.00, sorts desk, chair, lamp and has the desk on sale. Unsorted, both list chair, lamp, desk, in neither currency's price order. Their product pages show the same prices, the discounted one with its discount badge (-20% for the chair in USD, -68% for the desk in EUR); their cart lines cost 10.00.

Quantity price tiers are `TIERED_PRICES` in the same file, the same amounts in USD and EUR; no category lists the two products. `e2e-tiered-price` costs 20.00, from 5 units 18.00 and from 10 units 16.50, on its product page and in the cart, where each line is priced at the tier its own quantity reaches, for all its units. `e2e-tiered-price-on-sale` has the same tiers and a product discount to 16.00: its page lists no tier and its cart line costs 16.00 at every quantity.

The cart takes the fixture codes of `MOCK_DISCOUNT_CODES` in `src/services/cart.service.ts`, matched exactly as written; any other code is refused as invalid. Each kind of discount comes off only what it names, at most all of it, as a commercetools cart discount's target does. The cart names each discount in `discounts` with what it took off, and a discount off the items is spread over the lines' `total` by their price:

| Code                                      | Name                 | Discount                                                                                         |
| ----------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------ |
| `SAVE10`                                  | Summer sale          | 10.00 off the items                                                                              |
| `SAVE5`                                   | Newsletter thank-you | 5.00 off the items                                                                               |
| `OVER100`                                 | Large basket bonus   | 10.00 off the items while they sum to 100.00 or more; fewer items make it stop applying          |
| `MEMBERS10`                               | Members' offer       | 10.00 off the items for customers in the group `mock-members`, `notApplicable` for others        |
| `ORDER5`                                  | Welcome offer        | 5.00 off the total, items and shipping together (`discountOnTotal`)                              |
| `SHIP2`                                   | Cheaper shipping     | 2.00 off shipping once a delivery method is chosen (`shippingInfo.price.discountedPriceInCents`) |
| `INACTIVE`, `EXPIRED`, `NOTYET`, `USEDUP` | -                    | Refused: inactive, outside its validity period (`EXPIRED`, `NOTYET`), used up                    |

Category pages and search results sort by price (the price shown, discounted where there is one) and by name, both ways. The mock has no creation dates: its catalogue is generated newest first, so `newest` keeps the generated order.

Orders are placed `Open` with no delivery. Shipping is a back-office step: with `MOCK_COMMERCE_TEST_HOOKS=true`,
`POST /bff/mock-commerce/orders/<order id>/ship` with `{ "deliveries": 1 }` or `{ "deliveries": 2 }` ships the order
(`shipOrder` in `src/test-hooks`): one delivery with all its items and a DHL parcel with a tracking link, or two, the
second with a parcel whose carrier has no tracking page and one not tracked yet. An order shipped to several addresses
ships in one delivery per address that receives items instead, whatever the count: each with the quantities sent
there, the address's `shippingKey` and a DHL parcel with a tracking link. Anyone could ship any order there, so
leave it off on any other BFF, a public demo above all. The route is always mounted and answers 404 unless the variable
is `true`.

The same variable serves the rest of the back office. `POST /bff/mock-commerce/orders/<order id>/deliver` with
`{ "daysAgo": 0 }` marks a shipped order delivered, its deliveries dated that many days back (past the return window,
for example). `POST /bff/mock-commerce/orders/<order id>/returns/<return item id>` with `{ "status": "received" }`,
`"refunded"` or `"notRefunded"` moves a returned item on (`deliverOrder` and `progressReturn` in `src/test-hooks`).
`POST /bff/mock-commerce/stock/<slug>` with `{ "variantId": "<variant id>", "availableQuantity": 1 }` sets the stock of
a variant of a `STOCK_PRODUCTS` fixture for every cart and page until `"availableQuantity": null` restores
the fixture's, so a line can become short after it was added, and clears what orders took off. It changes the whole BFF
process: restore it after the test. `POST /bff/mock-commerce/customers/<customer id>/groups` with
`{ "customerGroupIds": ["mock-members"] }` replaces the customer's groups, `[]` for none; the id is the `id` of
`GET /bff/customer/me`. No shopper request sets a group. A code limited to a group a customer left stops applying at the
next change of their cart.
`POST /bff/mock-commerce/orders/missing-price/<cart id>` has that cart's order refused for a missing price from then on,
as when a price goes after the payment started (`removeCartPrice`).

## Service Provider

`MockServiceProviderImpl` (token `MOCK_SERVICE_PROVIDER`) implements `Port<'commerce'>` from `@core/integration-kit`.

## Usage

This module is used by the BFF (Backend for Frontend) when the shop config (`config/shop/shopin.config.ts`) chooses it: `npm run setup` wires its `integration` export into `config/shop/src/integrations.generated.ts`.

## Integration

The shop config (`config/shop/shopin.config.ts`) chooses it for its category; `npm run setup` then wires its `integration` export into the BFF's wiring (`config/shop/src/integrations.generated.ts`).

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
