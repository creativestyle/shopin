# Adding a commerce platform

A commerce integration is a package that serves the commerce port: the twelve services in
`PortServices['commerce']` (`core/integration-kit/src/index.ts`), whose methods and types are in
`core/contracts/src/core/data-source-interfaces.ts`. Start from the mock commerce, which serves all of them from
memory, and replace each service's source with calls to your platform. There is no scaffolding command.

## 1. Copy the mock

```bash
cp -r integrations/mock/commerce integrations/<vendor>/commerce
```

In the copy:

- `package.json`: name it `@integrations/<vendor>-commerce` (the boundary lint checks the name against the folders),
  drop `@faker-js/faker` and `@integrations/mock-core`, add your platform's SDK. The `NODE_OPTIONS` in its `test`
  script are only for faker (an ESM package): drop them too.
- `src/descriptor.ts`: your platform's `name` and `description`, the `env` names it reads (setup lists those
  missing from `.env`), which of them are `secrets` (the shop config refuses a key named like one), its `options`, each
  with a row in [shop-config.md](shop-config.md). Remove `mock: true`: with it the BFF does not start in production.
  Only a stand-in that must not serve a real shop, and needs no secrets, keeps it. Its variables go into
  `.env.example` in a block whose title names `integrations/<vendor>`, so setup can drop the block when the vendor is
  removed and the setup test checks it.
- `src/index.ts`: export `integration` with your module, its port token and a `classifyError` that reads your
  platform's errors (`not-found`, `conflict`, `bad-request`, `bad-gateway`, `unavailable`, `timeout`,
  `rate-limited`: a 429, which the shopper gets as a 503 and the circuit breaker does not count; `PortErrorKind`).
  The commercetools one is in `integrations/commercetools/commerce/src/index.ts`. Send your platform's reads through
  `retryingFetch` from `@core/integration-kit`, which retries a network error, 502, 503 and a short 429; pass the
  name of the header that carries a 429's wait when it is not `Retry-After`. It sets no timeout: give every call one by
  its type (a read by id, a query, a write, a token request) in your client, with the values documented next to it, as
  `integrations/commercetools/core/src/client.ts` does.
- `src/generators/` and `src/helpers/generateSeed.ts` build the mock's invented data: delete them once nothing
  uses them.
- `src/__tests__/`: delete `mock-*.spec.ts`, which test the mock's own data. Keep `contract.spec.ts`, with its
  `MockApiModule` import changed to your client module.

## 2. Replace the sources

| Mock code                                                                                                            | Replace with                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/client/client.module.ts` (`MockApi`, faker)                                                                     | Your platform's API client as a Nest provider. Read credentials with `ConfigService`, never `process.env`. A client your sign-in package shares goes into `integrations/<vendor>/core`                                                                                                                                                                                                    |
| `MockCoreModule`, `MockSessionService` (`@integrations/mock-core`)                                                   | Whom a request acts for: `COMMERCE_SESSION_TOKEN` (`CommerceSession.getOwner()`: a linked customer or a guest's anonymous id) when the sign-in is not yours; your own token under `ACCESS_TOKEN_TOKEN` when it is                                                                                                                                                                         |
| `services/product.service.ts`, `product-collection.service.ts`, `product-search.service.ts`, `navigation.service.ts` | Catalog calls (product by slug, category with paging, sort, filters and price range, search, the category tree), mapped to the product, collection, search and navigation schemas; `getSaleStatus`: per variant, whether it is still sold and its stock (no `availableQuantity` when untracked), for reordering an order; a product or variant outside the store's assortment is not sold |
| `services/store-config.service.ts`                                                                                   | The countries you ship to and sell in                                                                                                                                                                                                                                                                                                                                                     |
| `services/cart.service.ts`, `cart-payment.service.ts`                                                                | Your platform's cart: create, read, line items (`addLineItems` adds several in one update, all or none), addresses, shipping methods, discount codes, the payment method; carts kept in a `Map` today. A product the platform refuses as no longer sold, or one outside the store's assortment, is a `LineItemNotSoldError`. Each cart belongs to its language's store (below)            |
| `services/order.service.ts`                                                                                          | Order from cart, one order, the customer's orders (filtered by the shown number, the state and `withReturns`: only orders with a returned item), and `createReturn`: records items as requested on the customer's own order (else `NotFoundException`) at the given `version` (else `ConflictException`). Every order carries `returnItems`, `[]` while it has none                       |
| `services/customer.service.ts`, `customer-address.service.ts`                                                        | The signed-in customer's profile and address book                                                                                                                                                                                                                                                                                                                                         |
| `services/customer-link.service.ts`                                                                                  | Find or create the customer for a sign-in that is not yours (external id `<provider>\|<subject>`, verified e-mail), and hand a guest's cart over (`adoptGuest`), merged into the customer's active cart by `mergeGuestCart` from `@core/integration-kit`. With only your own sign-in, it still has to exist                                                                               |
| `services/wishlist.service.ts`                                                                                       | Wishlists (shopping lists), kept in a `Map` today                                                                                                                                                                                                                                                                                                                                         |
| `src/mock-service-provider.ts`                                                                                       | Keep: the class behind the port token, returning the twelve services from `getServices()`                                                                                                                                                                                                                                                                                                 |

A cart belongs to the language's store: `getCart` finds it only in the language that made it (else
`NotFoundException`), and `getActiveCart` is the newest active cart of the language's store. The commerce contract
does not check this.

The types guide each method: the service interfaces in `core/contracts` say what is called with what, and each
answer must parse with its schema. Optional schema fields may stay empty; the storefront then leaves that part out.
The storefront offers every sort in `SORT_OPTIONS` (`config/constants/src/sorting.ts`; `best-match` is relevance to the
search query, offered only by search, see `SORT_OPTIONS_BY_LISTING`): implement each one, in
an exhaustive `switch` as `sortProductCards` does, or the shop offers a sort that does not sort.

The cart and order summary shows the money fields as rows that add up to `grandTotal`, all amounts tax-inclusive
(gross): `subtotal` (the items at their price before cart discounts; sale prices are already in it) minus
`discountAmount` (every cart discount: on items, on shipping and on the cart total) plus
`shippingInfo.price.regularPriceInCents` (full shipping). It splits the discount by what it reduces: a shipping
discount goes into `shippingInfo.price.discountedPriceInCents` (the shipping to pay, at most the full price) and
shows on the shipping row, `discountOnTotal` (a part of `discountAmount`) gets its own row, and the rest stays on
the items. Leave both out and the whole discount shows on the items. `tax` is the tax already included in `grandTotal`,
not one of the rows that add up to it.

Each cart and order line carries `total`, for all its units: `regularPriceInCents` is the full price (before sale prices
and cart discounts), `discountedPriceInCents` what the platform charges, set only when that is lower. Take the charged
total from your platform, never unit price times quantity: tier prices and rounding make them differ. `discounts` lists
what is behind `discountAmount`, one entry per discount and `target` (`items`, `shipping` or `total`), with the `amount`
it took off there. Its `name`, in the request's language, is optional: without one the storefront shows the amount only
in its row.

commercetools: tax rates must be included in
the price, since its rows come from the cart's prices and `grandTotal` from `taxedPrice.totalGross`; with net prices
the rows do not add up to the total. The cart port contract
(`core/contracts/src/testing/cart-port.contract.ts`) checks these: the parts fit inside `discountAmount`, the
discount is at most `subtotal` plus full shipping, and the rows add up to `grandTotal`. It also checks that the charged
line totals add up to `subtotal` minus the items' part of the discount, and that `discounts` add up to the items,
shipping and total rows, each entry taking something off; an entry without a name passes. Give its setup a
`shippingAddress` your platform ships to, so shipping is in the sum.

Two parts of the ports are optional and only save calls. `addItemsToWishlist` adds several items in one update, all or
none, and refuses a wishlist past the given `expectedVersion`; without it the BFF adds a guest's items one by one at
sign-in. `knownVersion`, an option of `removeCartItem`, `setBillingAddress` and `removeDiscountCode`, is the version
of the cart last answered: send it first instead of reading the cart, and when it is old, read the cart and send the
update again. It is never a reason to refuse, and a platform without versions ignores it.

For calls over a list, use `mapCapped` from `@core/integration-kit` with `MAX_PARALLEL_CALLS`
(`config/constants/src/upstream.ts`), so a long list does not send all its requests at once.

Shipping one cart to several addresses is optional: a cart service that has `setShippingSplit`,
`setSplitShippingMethod` and `removeShippingSplit` (all three) and answers `splittable: true` on a cart gets the
checkout's "Ship to several addresses"; `getShippingMethods` with a split key answers that address's methods, and the
cart and order carry `shippingSplit` (address, delivery method and the quantity of each line per address). Each
delivery of such an order names the address it went to in `shippingKey` (that address's `shippingSplit` key), so
order detail lists it under that address. One without them leaves all three out. The rules, which the mock's `cart.service.ts` follows:

- A split replaces the previous one, its delivery methods included, and unsets the cart's single method. Each new
  address starts with your default method for it, or none: the checkout preselects the default either way.
- More of a line than the cart holds is a `ShippingSplitError('overAssigned')`; a cart that cannot split,
  `notSplittable`; an address no method serves, `noShippingMethod`.
- Setting one shipping address or one shipping method ends the split.
- A lowered line quantity is taken from the last addresses first, and a removed line from every address. A raised
  quantity stays partly unassigned until the shopper splits again. Payment does not start while a quantity is
  unassigned, an address has no method, or an address receives no items.

The store config lists at least one shipping country, each one also among the project countries: the checkout
shipping address offers only the shipping countries; billing addresses and the address book offer the project
countries.

## 3. Make it the shop's commerce

Setup installs only what the shop config names, so the new package becomes a workspace, with its SDK installed, once
the config uses it. The committed config signs in with the mock, which requires the mock commerce, so switch the
sign-in in the same call: `auth none` leaves it out (the shop then serves guests only; see
[Swapping the sign-in](swapping-sign-in.md)).

```bash
npm run use commerce <vendor> auth none  # with your own sign-in package: npm run use commerce <vendor> auth <vendor>
npm run config:check && npm run check-types && npm run lint && npm run test
```

The boundary lint runs over your package from the moment it exists; the CI matrix on `main` switches to it and
removes it in turn without further setup.

## 4. Run the contract suite

`commerceContract` from `@core/integration-kit/testing` walks a shopper's path through every method (catalog, a
guest cart through checkout, a customer linked from an outside sign-in with addresses and a wishlist, an order and
its return). It returns every answer that does not parse, every call that throws, and every write that did not take
effect (a line not added, an address not stored, an order not listed). An unknown product or category slug must
answer 404, and a listed product must answer the slug its card links. The mock runs it in
`integrations/mock/commerce/src/__tests__/contract.spec.ts`, which builds the module with Nest's testing module and
stand-ins for what the BFF provides (language, the commerce session's owner, a logger).

`hungCallContract`, from the same entry, checks your timeouts: a platform that never answers ends the call exactly at
its timeout, as the kind `timeout`. It is not part of `commerceContract`, so run it once per call type on fake timers,
as `integrations/commercetools/core/src/__tests__/timeout.spec.ts` does. It needs no account and stays in `test`.

The mock needs no account, so its run is part of `npm run test`. Against a real platform:

- **Keep it out of `test`.** `npm run test` and the CI matrix run without your credentials (turbo passes no
  variables a task does not list). Move the spec to its own script, e.g. `"test:contract": "jest --testRegex
contract\\.spec\\.ts$"`, and exclude it from `test`: set the package's jest `testRegex` to
  `^(?!.*contract\\.spec\\.ts$).*\\.spec\\.ts$` (the script's `--testRegex` overrides it). Not
  `testPathIgnorePatterns`, which applies to the script's run too.
- **Give the stand-in what your module injects:** your token under `ACCESS_TOKEN_TOKEN` if your sign-in is the
  platform's own, `ConfigModule.forRoot()` if you read credentials with `ConfigService`.
- **Give it a `deliverOrder`** if your test project can ship and deliver an order, as its back office would: the
  return steps run on that delivered order. Without it the suite does not call `createReturn`, since a platform may
  refuse to return items of an order not delivered (the BFF never asks for that). The mock delivers through its
  test hooks.
- **Give it a `limitedStockSlug`** if your test project has a product whose shown variant tracks stock with some
  left, fewer than a cart line's maximum: the stock checks add up to that stock and leave it as they found it.
  Without it they do not run.
- **Give it a `currencyPriced`** collection, `{ slug, currency }`, if your test project has one whose few products
  are priced otherwise in other currencies (another price order, another product discounted, another range), with
  the currency the stand-in's language pays in: the price range, both price sorts and the sale filter must follow the
  prices its cards show, in that currency. List its products unsorted in neither price order, and give one a discount
  that moves it past another, so a sort that is not applied, or one by the regular price, shows. Run the suite once
  per language whose currency differs, as the mock does in en-US and de-DE. Without it the price checks do not run.
- **Run it against a test project** with its credentials in the environment and a `discountCode` it accepts:

```bash
npm run test:contract -w @integrations/<vendor>-commerce
```
