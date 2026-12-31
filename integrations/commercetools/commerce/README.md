# @integrations/commercetools-commerce

NestJS module that integrates [Commercetools](https://commercetools.com/) with the SHOPin storefront accelerator. Implements product catalog, cart, checkout, navigation, and customer services against the Commercetools API.

## Overview

This module implements the commerce port (`Port<'commerce'>` from `@core/integration-kit`): product, search, cart, order, customer and navigation requests go through it when the shop config chooses commercetools for commerce.

## Environment Variables

Env are set in the **repo root `.env`**. See [root `.env.example`](../../../.env.example) for descriptions. This module uses: `COMMERCETOOLS_CLIENT_ID`, `COMMERCETOOLS_CLIENT_SECRET`, `COMMERCETOOLS_PROJECT_KEY`, `COMMERCETOOLS_API_URL`, `COMMERCETOOLS_AUTH_URL`, `COMMERCETOOLS_STORE_KEYS`.

## API client scopes

Create the API client in **Merchant Center → Settings → Developer settings → API clients** (its key becomes `COMMERCETOOLS_CLIENT_ID` and `COMMERCETOOLS_CLIENT_SECRET`), or let `npm run bootstrap -w @integrations/commercetools-bootstrap` create it with exactly these scopes. At start the BFF asks commercetools for the client's token: a rejected client makes commerce (and commercetools sign-in) unavailable, an accepted one has its scopes checked, and any it lacks are logged; `manage_project` covers all of them.

Every commercetools shop:

| Scopes                                                                                                               | Used for                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `view_published_products`, `manage_my_payments`, `manage_my_orders`, `manage_my_profile`, `manage_my_shopping_lists` | Customer and guest tokens (the client can only hand out scopes it holds)                                                                                       |
| `create_anonymous_token`                                                                                             | Guest tokens                                                                                                                                                   |
| `view_categories`                                                                                                    | Categories                                                                                                                                                     |
| `view_products`                                                                                                      | Product types, inventory, product tailoring                                                                                                                    |
| `view_stores`                                                                                                        | Stores by key                                                                                                                                                  |
| `view_product_selections`                                                                                            | The store's Product Selections, a product's assignments to them                                                                                                |
| `view_project_settings`                                                                                              | The project (countries, currencies, languages)                                                                                                                 |
| `manage_customers`                                                                                                   | Sign-up, e-mail confirmation and password tokens, password reset, sign-in                                                                                      |
| `view_customers`                                                                                                     | Customer lookup by e-mail                                                                                                                                      |
| `manage_orders`, `manage_payments`, `view_payments`                                                                  | Each payment the shopper starts (its provider id), and the order and payment that paid it, when the provider confirms it                                       |
| `manage_orders`                                                                                                      | `Multiple` carts (the default `shippingMode`): adding and removing their shipping methods, see [Shipping to several addresses](#shipping-to-several-addresses) |

Each payment the shopper starts is a commercetools Payment of the cart, by the provider's id (`interfaceId`), and stays there: the one that paid the order has a successful Charge or Authorization, one paid but not ordered a Refund (a CancelAuthorization for an authorization) for its own provider id (refund due): `Initial` until the payment integration gave the payment back, then `Success`. When the order was refused for a missing price or tax rate, `paymentStatus.interfaceText` of that Payment holds `missingPrice` or `missingTaxRate`, written with the mark, so every later return can name it. One left `Initial` may already have been given back: when the refund succeeded and recording it failed, the BFF logs "Payment given back, not recorded" and it stays `Initial` until the next return or notification. Before giving one back by hand, check that log or the payment provider; one the provider has not given back needs an operator (the BFF logs it and asks again at the next return or notification). Marking also recalculates the cart, changing its version, so an order of it already being created with that payment is refused (commercetools checks the cart version) and never lands after the mark; when that order landed first, the mark is withdrawn (`Failure`) and the payment stays the order's. Accepted risk: the shopper's token stays in the BFF's encrypted session, which sends no Payment updates through it; whoever got hold of one could, with `manage_my_payments`, add transactions to or delete that shopper's own Payments, affecting only their own cart, while the shop still orders only what the provider confirms.

Only when the shop can serve a request without commercetools' own sign-in (an outside sign-in provider, or no sign-in at all), since commerce then acts for the shopper through the project API:

| Scopes                                   | Used for                    |
| ---------------------------------------- | --------------------------- |
| `manage_shopping_lists`                  | Wishlists                   |
| `view_shipping_methods` or `view_orders` | Shipping methods for a cart |

Only when `CART_WRITABLE_FIELDS` names a field (see [Cart fields](#cart-fields)):

| Scopes       | Used for                                         |
| ------------ | ------------------------------------------------ |
| `view_types` | The cart Type's id, to tell it from another Type |

Only when `PRODUCT_ATTRIBUTE_GROUPS` names a group (see [Product description and attributes](#product-description-and-attributes)):

| Scopes                  | Used for                               |
| ----------------------- | -------------------------------------- |
| `view_attribute_groups` | The groups' names and their attributes |

Scopes count literally: commercetools advises not to rely on one scope implying another.

## Configuring stores and shipping destinations

Each storefront language ([`config/locales.json`](../../../config/locales.json)) is served by one commercetools **Store**. Give the store key per language in the shop config's `storeKeys` option; `npm run use demo` writes the demo project's stores:

```ts
// config/shop/shopin.config.ts
commerce: { use: "commercetools", options: { storeKeys: { "en-US": "us-store", "de-DE": "eu-store" } } },
```

A server can set its own stores in `COMMERCETOOLS_STORE_KEYS` (`en-US:us-store,de-DE:eu-store`, in `.env` or the environment); `storeKeys` wins for the languages it names. Setup and `npm run use` refuse commercetools commerce with neither, and a language with neither stops the BFF at start, naming both; a key that names no Store fails the product page, category listings, search and add to cart with a 500, and the BFF log names the key and the language. `npm run use` rewrites a choice with options when it is on one line; a choice written over several lines is edited by hand.

**Carts and orders** belong to one Store: the shop makes, reads and changes a cart through its language's Store (commercetools' in-store API), so commercetools answers 404 for a cart of another Store, or of none. A paid cart is ordered, and a return added, in the Store the cart or order has, whatever the language. The order history shows the customer's orders of every Store, and those without one. Four things to know:

- Each Store's **Countries** must include its language's country (`US` for en-US): commercetools refuses a cart for a country the Store does not have, and add to cart fails.
- Give each language its own Store. Two languages sharing one keep a guest cart each, since the cart cookie is named by the language.
- Carts made before the shop used in-store carts have no Store, and commercetools cannot give them one: the shopper starts with an empty cart.
- commercetools' own sign-in merges only the guest's and the customer's latest carts, and not when they are of different Stores, or of one Store and none: "if a Store or Business Unit is assigned to either Cart, it must match across both Carts" ([Cart merge](https://docs.commercetools.com/api/carts-orders-apis-overview)). The guest's carts become the customer's either way, so their lines stay reachable in their Store. The limit: the customer can end up with two active carts in one Store; the shop shows the one changed last, and the other stays in commercetools.

**Channels** are read from the store, not configured here. When the store has a distribution channel, product prices (product page, search, category listings, wishlist) and the lines added to the cart are priced by it; with several, the first is used and the BFF logs which. Lines carry no supply channel, so stock is read from each variant's inventory entry without one (see [Stock when ordering](#stock-when-ordering)). The BFF reads each store again after 5 minutes, so a Store channel change needs no restart; pages the storefront caches show it once they revalidate. A store that cannot be read is logged and read again on the next request; meanwhile the store read before is used. When there is none, or the store no longer exists (404), the pages that read the assortment and add to cart fail (see Assortment); only the wishlist still prices without a channel.

**Price filters and sorts** on category listings and search results (the price range, Min and Max, both price sorts and the sale filter) read the prices of every variant in the shopper's currency, of their country or none and of the store's channel or none, without a customer group, at their amount after product discounts; a card shows only its master variant's price, the most specific of these. A product with more than one such price (one for the country and one without, one for the channel and one without, or variants priced or discounted differently) can widen the range past the amounts the cards show, sort by another of its prices, and pass Min and Max or the sale filter on a price its card does not show: Product Search cannot pick the one price that price selection picks.

**Assortment** follows the store's Product Selections, read with the store (so a change shows within 5 minutes, in search once commercetools has indexed it). A store without selections, or with only inactive exclusion ones, offers the whole catalog; one whose selections are all inactive, an inclusion one among them, offers nothing. Otherwise category listings, search and suggestions ask Product Search for the store's products only (the `stores` field), a product the store does not offer answers 404 on its page and shows only the variants its selections offer, and adding it (or a variant the store does not offer) to the cart is refused as no longer sold (400 on the cart route); added without a variant, a product gets its first offered one. Listing and search cards do not read variant selections: under a variant-level selection a card still shows the master variant's price (on a Modular project the first variant's) and counts every variant. A store that cannot be read keeps its assortment from the read before; until it was read once, listings, search, suggestions, the product page and add to cart fail with a 5xx (502, 503 or 504 depending on the commercetools answer, or 500 when the store key names no store) rather than show the whole catalog or a 404.

**When adding a new locale**, also create (or designate) a matching Store in the Merchant Center with the correct languages configured, then add its key to `storeKeys` or `COMMERCETOOLS_STORE_KEYS`. In an empty project, `npm run bootstrap -w @integrations/commercetools-bootstrap` creates `us-store` (en-US) and `eu-store` (de-DE).

**Shipping-country dropdown** — the address form in checkout reads the store's `countries` list directly from the commercetools Store resource. To control which countries appear in the dropdown:

1. Open **Merchant Center → Settings → Stores → <your store>**.
2. Under **Countries**, add every ISO 3166-1 alpha-2 code you want to ship to (e.g. `DE`, `AT`, `CH`).
3. Save. No restart is needed: the BFF reads each Store again after 5 minutes, and the storefront keeps the store config for up to `STORE_CONFIG_REVALIDATE_SECONDS` (an hour), so the dropdown shows the change within about an hour.

If a Store has **no countries configured** or the Store fetch fails, the storefront logs a warning and `shippingCountries` is `[]` — the shipping country dropdown in checkout will be empty. Likewise, if the commercetools project fetch fails or returns no countries, `projectCountries` is `[]` and billing address forms and customer account address management will render with an empty country dropdown. A sensible fallback varies per project; callers that need a guaranteed non-empty list should pass an explicit `countries` prop to `AddressForm`.

## Product description and attributes

The **description** may be plain text or the HTML the Merchant Center's rich text editor writes. The BFF turns both into SHOPin's neutral rich text (`src/helpers/description-to-rich-text.ts`): paragraphs, headings (as h3 to h6), lists, quotes, rules, bold, italic, underline and code stay. Of any other tag, links and images included, only the text stays; scripts and styles go with their content, and no attribute is read. In plain text each line is a paragraph, and lines starting with `- `, `* ` or `•` are a list.

**Attributes** show only from the attribute groups the shop names, so an internal one (a purchase price, say) is not published by accident. Name the groups' keys, in display order, in `PRODUCT_ATTRIBUTE_GROUPS` (`integrations/commercetools/core/src/shop-scopes.ts`, empty by default) and give the API client `view_attribute_groups`. Each group needs a key in the Merchant Center; names and labels show in the shopper's language, and an attribute in two named groups shows in the first. A text attribute with the input hint `MultiLine` (care instructions, for example) becomes a section of its own, read like the description. References, nested attributes and empty values are left out. A variant attribute shoppers choose by is on the page whatever its group.

The groups are read once and again after 5 minutes. A read that fails (a missing scope, for example) is logged as `Failed to read commercetools attribute groups.` and tried again after 60 seconds: the page shows the groups read before, or no attributes. A named key the project does not have is logged by name.

## Modular catalog (standalone variants)

A project whose `productCatalogModel` is `Modular` keeps variants as resources of their own: its product projections carry no variants. The shop works on it with no setting and no extra scope. A product read without a master variant gets its variants from [Variant Projections](https://docs.commercetools.com/api/projects/variant-projections), in the shape of a Classic product (`withVariants` in `src/helpers/standalone-variants.ts`); a product read with one causes no extra request, so a Classic project is served as before. The one exception is a reorder (`addLineItems`) with a line that names no variant: it reads the product on a Classic project too.

- **The first variant**, a card's price, image and link and what the product page opens on, is the default variant, else the one with the lowest number.
- **Cards:** a page of products reads 500 variants in one request. When its products have more together, those found without their default variant, or with one variant only, are read on, at most 5 reads at a time, until that is settled. A product without a published default variant is then read to its end.
- **Product page:** all variants, up to 10,000, at most 5 reads at a time.
- **Stock** is not in a variant projection: the product page, add to cart and reorder read it from the inventory, 200 SKUs a read.
- **Add to cart** always names the variant. A product without a published variant is not listed, has no page and cannot be added; a failed read of the variants or their stock fails the request.
- **Cart:** its lines are labelled from all variants of their products, so every 500 variants of the products in a cart cost one request each time the cart is read.
- **Search:** commercetools' Product Search for Modular projects is in public beta. The Algolia integration's sync does not support such a project: it reads embedded variants only, and can replace the index with records without prices. Leave `search` to commercetools.
- A project in migration (`InMigration`) still embeds its variants and is served as a Classic one.

The tests run against a local fake project; nothing has been run against a real Modular project yet.

## Product Tailoring

A product can show other data in one store than in the rest of the shop through commercetools **Product Tailoring**: in the **Merchant Center**, open the product, pick the store and set its name, description, slug, meta title, meta description, attributes or variant images there. The storefront reads the tailoring of the language's store (see [Configuring stores](#configuring-stores-and-shipping-destinations)) and shows it on the product page (name, description, [shown attributes](#product-description-and-attributes), gallery, breadcrumb, page title and meta description) and on the product cards of search, category listings and the wishlist. Each field is taken over only when the tailoring sets it for the language; the others, and prices, categories and the attributes shoppers choose a variant by, stay the product's own. Only **published** tailoring is shown: a staged change or an unpublished tailoring never is. A tailoring read that fails is logged and the original data is shown; a tailored slug the BFF already knows still opens the product.

Limits:

- Search, sorting and filters use the product's own values: a shopper finds a product by its original name, not by its tailored one, and lists sort by the original name.
- A tailored slug is the product URL in the languages of its store; a language served by another store keeps the product's original slug in the language switcher and in the page's hreflang links, even where its own store tailors it.
- Tailored slugs are looked up in a list of each store's published tailoring that the BFF reads on a store's first product page and again in the background after 5 minutes, answering from the old list meanwhile, and at once when a slug is not in a list older than 60 seconds: a newly published tailored slug opens within a minute, and an old one stops opening the product as soon as its tailoring changes. The original slug opens the product, unless another product's tailoring in that store uses it as its slug (from the request after the list is read). Pages the storefront caches show a tailoring change once they revalidate.

### Tailoring against recorded answers

`commercetools-product-tailoring.recorded.ts` checks tailoring against your project: an unpublished tailoring is never returned, a product without published tailoring in a store shows its own data there, and a published tailoring, when the project has one, is shown on the product page and the cards (skipped, saying so, when there is none). Record and replay it like the [search keywords](#search-against-recorded-answers), with read-only requests; the recording goes to `.recordings/product-tailoring.json` (gitignored, never committed):

```sh
npm run tailoring:record -w @integrations/commercetools-commerce
npm run tailoring:replay -w @integrations/commercetools-commerce
```

## Shipping to several addresses

The shop config's `shippingMode` option sets the commercetools shipping mode of new carts. A cart keeps the mode it was created with, so a change applies to carts created after it.

```ts
// config/shop/shopin.config.ts
commerce: { use: "commercetools", options: { storeKeys: { … }, shippingMode: "Single" } },
```

- `Multiple` (the default): a cart can ship to several addresses, each with its own delivery method (`splittable` on the cart, the checkout's "Ship to several addresses"). Every address of a split starts with the default method commercetools matches for it. A cart shipping to one address keeps that address and method as the one entry keyed `_single`.
- `Single`: one address and one method per cart; checkout offers no split.

The My Carts API that acts for the shopper has no action that adds or removes a shipping method of a `Multiple` cart. Those writes go through the shop's own API client, after the cart was read through the shopper's token, so only the shopper's own cart is written: the client needs `manage_orders` (see [API client scopes](#api-client-scopes)). Without it, choosing a delivery method fails on `Multiple` carts; set `shippingMode: "Single"` for a client that lacks it.

Every item of a `Multiple` cart must be sent to an address with a method before commercetools creates its order; payment does not start until it is (`unassignedQuantity`, `missingShippingMethod`). A quantity raised after the split stays partly unsent until the shopper splits again; a lowered one is taken from the last addresses first.

## Stock when ordering

The shop config's `inventoryMode` option sets the commercetools inventory mode of new carts. A cart keeps the mode it was created with, so a change applies to carts created after it; a cart created before keeps ordering in its old mode. The exception: at sign-up the new account gets a copy of the guest's cart in the guest cart's inventory mode (and shipping mode), not the option's, so a guest cart from before a change becomes a new cart in its old mode.

```ts
// config/shop/shopin.config.ts
commerce: { use: "commercetools", options: { storeKeys: { … }, inventoryMode: "TrackOnly" } },
```

- `ReserveOnOrder` (the default): commercetools checks the stock when it creates the order and deducts it, and refuses an order for more than the available stock. An inventory entry with a restock period accepts the order as a back order instead.
- `TrackOnly`: the order deducts the stock without checking it, so two shoppers can buy the last item.
- `None`: stock is neither checked nor deducted, and the cart caps no line by stock.

No mode holds stock while it sits in a cart. In `ReserveOnOrder` and `TrackOnly`, every variant the shop sells needs an inventory entry: without one, commercetools refuses the order. Stock is not added up over supply channels: the product page reads a variant's inventory entry without a supply channel, and the cart and the out-of-stock refusal read the entry of the line's own supply channel (the one without a channel for a line without one). Lines the shop adds carry no supply channel, so each variant needs an inventory entry without one; stock kept only in supply channels sets no limit on the product page or in the cart.

## Shipping method delivery time

The delivery estimate shown next to each option in the checkout delivery step, on the order confirmation page and in the account's last-order summary comes from a custom field on the shipping method. Commercetools has no built-in field for it, so the project needs this custom Type:

| Setting          | Value                                                  |
| ---------------- | ------------------------------------------------------ |
| Resource type id | `shipping-method`                                      |
| Field name       | `deliveryTime` (`SHIPPING_METHOD_DELIVERY_TIME_FIELD`) |
| Field type       | `LocalizedString`                                      |

Create the Type in **Merchant Center → Settings → Project settings → Custom Types** (or through the API; in an empty project `npm run bootstrap -w @integrations/commercetools-bootstrap` creates it as `shopin-shipping-method`), then set a value per language on each shipping method under **Settings → Project settings → Shipping methods**, e.g. `en-US: "2-3 business days"`, `de-DE: "2-3 Werktage"`. The storefront puts the value after a label ("Delivery in {time}" in English, "Lieferzeit: {time}" in German), so enter only the time span.

Without the Type, or for a method without a value, no delivery time is shown and everything else works as before. A field with a different type (e.g. a plain `String`) is ignored rather than failing the cart or order request.

## Cart fields

Fields of your own on the cart live in a custom Type with key `shopin-cart` (`CART_TYPE_KEY` in `src/cart-fields.ts`), resource type id `order` (carts and orders share it). Name a field of that Type in `CART_WRITABLE_FIELDS` (`integrations/commercetools/core/src/shop-scopes.ts`) to let the shopper set it through `PUT /bff/cart/fields`; the BFF refuses any other name. The field must also exist on the `shopin-cart` Type: add it in Merchant Center, or, before bootstrapping an empty project, to `fieldDefinitions` in `integrations/commercetools/bootstrap/snapshot/types.json` (the bootstrap never changes a Type that exists). Add fields the shopper only reads in `cartFields.read`, from any part of the commercetools cart. Values are strings (up to 500 characters), numbers or booleans. The first field set on a cart without a custom Type sets `shopin-cart` on it; a cart that already carries another Type (e.g. an extension's) is refused rather than overwritten. Names follow `^[a-z][A-Za-z0-9]{0,39}$`, at most 20 fields; a field `read` returns outside these limits is left out of the cart.

A writable name must not also be a field of another Type a cart can carry: the cart is read by field name, not by Type (shopper tokens cannot expand it), so that Type's value would show as the shopper's.

### Cart contract against your project

`npm run test:contract -w @integrations/commercetools-commerce` runs the cart port contract (discount codes, cart fields) and the paid-order port contract (payment attempts, orders) against the project, with the `COMMERCETOOLS_*` variables of `.env` exported and:

- the `shopin-cart` Type with a `giftMessage` field of type `String`, and `view_types` on the API client
- a published product whose master variant has a price in the currency of the shop's default language, for every customer (the first one found is used); if the Store of that language has active Product Selections, they must offer this product
- a Store for every shop language, from `storeKeys` in the shop config or `COMMERCETOOLS_STORE_KEYS`: the run makes its carts in the default language's Store, whose countries must include that language's country
- tax rates included in the price (**Settings → Project settings → Taxes**, "Included in price"), as for the storefront: the cart's subtotal, shipping and discount rows come from its prices, its total from `taxedPrice.totalGross`, so with net prices the cart summary does not add up to the total and the shipping contract test fails
- `manage_cart_discounts` and `manage_discount_codes`: the run creates two discount codes that stack, each a fixed amount off (`centAmount` 100,000,000 in the cart's currency, so together they exceed the cart and the cap applies), and one valid only an hour from now, and deletes them and their cart discounts when it ends. Give the run an API client of its own with these scopes, exporting its id and secret as `COMMERCETOOLS_CLIENT_ID` and `COMMERCETOOLS_CLIENT_SECRET` for the run only; never add them to the client the BFF uses, whose secret would then create discounts
- `manage_orders`, `manage_payments` and `view_payments`, as for the BFF: the paid-order contract starts payments, orders carts and marks refunds (not checked up front: a missing one fails its tests with 403)

What else the project lacks is named in one error before any test runs. The guests are served through the project API (as for a sign-in outside commercetools), so a commercetools sign-in's own `me()` adding a Payment the project API made is not covered. Each test makes a guest cart of its own, which is left in the project, as are the paid-order contract's orders and Payments. A run that is killed leaves its cart discounts behind, expiring within two hours of the run: their keys start with `shopin-contract-` and they are safe to delete.

### Store assortment through the BFF routes

`npm run test:routes -w @integrations/commercetools-commerce` starts the built BFF (`nest build` in `apps/bff`) over a local fake commercetools project and checks listing, search, suggestions, product page and add to cart for stores with and without Product Selections (on a Classic and on a [Modular](#modular-catalog-standalone-variants) project), the [customer groups](#customer-groups) of a signed-in member and a guest, and that a group's cart discount shows on a member's cart only (the fake grants it by the customer's group and reads no cart predicate). It reaches no project: the BFF gets only the fake's `COMMERCETOOLS_*` values and no other vendor's variables. It skips itself, saying why, unless the shop config serves commerce from commercetools, search from commerce, and every other category from commercetools or the mock. The customer groups part is also skipped without the commercetools sign-in (`auth`).

## Customer groups

`GET /bff/customer/me` returns the ids of every group the signed-in customer is assigned to as `customerGroupIds`, `[]` for none; a guest gets an empty body, still with status 200. They come from the customer's `customerGroupAssignments`; the single legacy `customerGroup` is not read. [Synthetic checks](#synthetic-orders) are the one place that still needs the legacy field. commercetools recommends using [only the assignments](https://docs.commercetools.com/api/customers-apis-overview) in new projects.

A cart discount for members needs no code: commercetools checks the cart's customer itself. Limit it with this cart predicate, with your group's key:

```
customer.customerGroupAssignments.customerGroup.key contains "members"
```

A predicate on `customer.customerGroup` reads the legacy field and misses customers who have only assignments ([migration guide](https://docs.commercetools.com/guides/migration-guides/multiple-customer-groups)).

## Synthetic orders

An order a synthetic check places is flagged by its customer, never by the `x-synthetic-traffic` header (any client can send a header; that one only tags logs and spans). Synthetic checks that order on a real project sign in as a test account in the customer group `synthetic-checks`:

1. Merchant Center → Customers → Customer groups: add one with the key `synthetic-checks`.
2. Set each test account's `customerGroup` field to it before the account shops, and don't rely on a group assignment instead. Place a test order and check that its `customerGroup` is this group before you rely on the skip in step 3. commercetools takes the group onto a cart when the customer is set, so a cart the account already has keeps no group (delete it).
3. In every consumer of new orders (fulfilment, the order e-mail, an OMS subscription): skip orders in that group. An order's `customerGroup` is a reference (`{ "typeId": "customer-group", "id": "…" }`), not the key: look up the group's id once (`GET /{projectKey}/customer-groups/key=synthetic-checks`) and compare `customerGroup.id` with it, or expand `customerGroup` and compare `customerGroup.obj.key`.

commercetools sets a cart's and so its order's `customerGroup` from its customer; a shopper cannot change it (the `/me` cart and customer update actions have no Set Customer Group), and the BFF never sets it. A test account without this `customerGroup`, or a project without the group, places orders that look real and are shipped and e-mailed. Guest checkouts by synthetic checks belong on test projects only.

## Search keywords

Product search (the header search and the search results page) finds a product by a word of its name or of one of its **search keywords** in the shopper's language, as they type: "trou" finds a product with the keyword "trousers". commercetools has no synonym list, so the other words shoppers use for a product go into its search keywords: in the **Merchant Center**, open the product and add them per language under its search keywords. They are searched as soon as the product is saved (published, for the live catalog), without a deploy, and only in their language: an `en-US` keyword finds nothing on the `de-DE` storefront. With Algolia as the shop's search integration, the [index sync](../../algolia/search/README.md#search-keywords-and-synonyms) copies them into the index.

### Search against recorded answers

`commercetools-search-keywords.recorded.ts` checks the search query against your project: a product's keyword finds it in its language, not in another, and a word that is neither a keyword nor in a name finds nothing. Record the project's answers once, with read-only catalog requests and the `COMMERCETOOLS_*` variables of the root `.env`; the recording goes to `.recordings/search-keywords.json` (gitignored, never committed) and keeps no token, header or credential, the same way as the contract recording. Then replay it offline:

```sh
npm run search-keywords:record -w @integrations/commercetools-commerce
npm run search-keywords:replay -w @integrations/commercetools-commerce
```

It needs a published product with a search keyword that neither its names nor its keywords in the other languages match. Record again after the requests change: a request that is not in the recording (also one whose failure the services only log, such as a tailoring read), or a recorded one the test no longer makes, fails the replay.

## Customer search for service staff

SHOPin has no service tool of its own: service staff find a customer in the commercetools **Merchant Center**, under **Customers > Customer list**, by email, first or last name, or customer number. The list is searchable only after the project's customers are indexed for search (below). Their Team needs the **View all: Customers** permission, or **View and edit all: Customers** to change the customer ([user permissions](https://docs.commercetools.com/merchant-center/user-permissions)).

[Customer Search](https://docs.commercetools.com/api/customers-overview) is off by default. Turn it on in the customer list with **Index my customers now** ([Index Customers for search](https://docs.commercetools.com/merchant-center/customers#index-customers-for-search)), or through the Project API with the [Change Customer Search Status](https://docs.commercetools.com/api/projects/project) update action, which needs the `manage_project_settings` scope: use an API client of its own for it, never the client the BFF uses. Indexing runs in the background and takes a few minutes; searches fail until it is done. It switches itself off after 30 days without a customer search; turn it on again the same way. Check its status with [Get indexing status of Customer Search](https://docs.commercetools.com/api/projects/customer-search) (`GET /{projectKey}/customers/search/indexing-status`).

commercetools meant Customer Search for the back office, not for the storefront, so SHOPin offers shoppers no customer search and the BFF never calls it.

## commercetools limits

The [API limits](https://docs.commercetools.com/api/limits) and the [Product Search limits](https://docs.commercetools.com/api/search-query-language) the storefront can reach, and what keeps each request within them:

| Limit                          | Value                    | Kept by                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Query page size                | 500                      | Product types are read 500 at a time (`PRODUCT_TYPES_FETCH_LIMIT`), page after page, sorted by id, until a page comes back short (`FilterableAttributesCacheService`). Product projections for a search page are read by its ids, at most 100. The wishlist reads all its products before it pages them: at most 250, the default number of line items a shopping list can hold. Product tailoring is read with a `limit` of the number of ids asked for (`helpers/fetch-tailorings.ts`: a search page, a wishlist or one product), and a store's tailored slugs 500 at a time by last id (`src/config/tailored-slugs.ts`). Stock is read 500 at a time with a growing offset (`fetchStockByKey` in `helpers/inventory-stock.ts`): for the cart (`CartService`), and for the lines of an order commercetools refused for stock (`PaidOrderService`). One page of at most 500, with no second page: the cart's distinct products (`helpers/line-item-products.ts`), the category reads of `NavigationService` and `ProductCollectionService`, and a product's selection assignments (`helpers/assortment.ts`). On a Modular project, variants are read 500 at a time (`helpers/standalone-variants.ts`). Not kept within 500: reorder reads every distinct product of the order with a `limit` of their number (`getSaleStatus` in `ProductService`), and order history sends the `limit` of `GET /order` on unchanged (`OrderService`; the BFF takes any positive number, 20 without one). |
| Query offset                   | 10,000                   | Product type paging: a project has at most 1,000 product types by default, so the offset stays at 1,000 or below (1,000 types: a third request at offset 1,000, which comes back empty). Order history: `OrderService` (`ORDER_LIST_MAX_OFFSET`) reports only the orders pages can reach and answers a page past offset 10,000 as an empty page, so the list moves to its last page. The stock read (`fetchStockByKey` in `helpers/inventory-stock.ts`, called by `CartService` and `PaidOrderService`) raises its offset by the entries read; nothing stops it at 10,000. Variants of a Modular project: products with 10,000 or more together are read in halves, and one product has at most 10,000.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Product Search page size       | 1 to 100                 | The BFF refuses a `limit` outside 1 to 100 with 400 (`LimitSchema`); on search results `withinSearchWindow` in `helpers/faceted-search.ts` caps it at 100 again.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Product Search window          | the first 10,000 results | Search results only: `withinSearchWindow` (`searchWindow` on `FacetedSearchParams`, set by `ProductSearchService`) sends a page past result 10,000 as the last page inside it (24 a page: page 417, 16 results), so the shopper sees products, not an error. The search response names the window (`maxPageableResults`), so the search results page offers no page past result 10,000 and shows a later page as page 417. Category listings page as asked.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Values per facet               | 200                      | Every distinct facet is sent with a `limit` of at most 200 (`MAX_FACET_VALUES`), in the results request and in the counts request. A filter lists up to 200 values (10, the commercetools default, without a `limit`). The price range is not a list of values, so this limit does not apply to it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Facets per request             | not documented           | Our own cap of 50, the price facet included (`MAX_FACETS` in `FilterableAttributesCacheService`): searchable attributes past the 49th are not filterable, and the BFF logs a warning naming them once per process. Which ones stay follows the product type `key`, then the order of the attributes in the type; types without a key come last.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Request body / URL and headers | 14 MB / about 15 KB      | A product projection read by the ids of one search page: at most 100 ids in its `where`, about 4.5 KB. The wishlist's by at most 250 ids, about 11.5 KB, not split into chunks. Not bounded: the reads of the cart and reorder by `in` clause are not split into chunks either. For the cart these are the product projections of its line items (`helpers/line-item-products.ts`, one id per distinct product) and its inventory (`fetchStockByKey`, one per distinct SKU: `CartService` for the lines that track stock, `PaidOrderService` for those of an order refused for stock); each id or SKU adds its own length plus about 10 characters once URL-encoded, so a cart or an order of a few hundred distinct products can pass the URL limit. Nothing bounds them today. The variants of a Modular project are read by the same product ids, and for a wishlist or a reorder by the variant numbers as well. No request body comes near 14 MB.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| GraphQL query complexity       | below 20,000             | Not reached: the storefront sends no GraphQL request.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| API Extensions                 | 25 per project           | Not reached: the storefront registers no API Extension.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

Production projects have no rate limit; non-production projects do, so a load test belongs on a production project. Product Search is indexed with a short delay: a product change shows in search results a little after it is saved, so a test must not expect it at once.

## Service Provider

The module includes `CommercetoolsServiceProvider` that implements the `DataSourceServiceProvider` interface, providing access to all Commercetools services through a unified interface.

## Usage

This module is used by the BFF (Backend for Frontend) when the shop config (`config/shop/shopin.config.ts`) chooses it: `npm run setup` wires its `integration` export into `config/shop/src/integrations.generated.ts`.

## Integration

The shop config (`config/shop/shopin.config.ts`) chooses it for its category; `npm run setup` then wires its `integration` export into the BFF's wiring (`config/shop/src/integrations.generated.ts`).

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
