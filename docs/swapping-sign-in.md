# Swapping the sign-in

Sign-in is the `auth` category: an integration that signs shoppers up, in and out, and resets passwords. It answers
with an `Identity` (`core/contracts/src/auth/identity.ts`): the provider, the person's stable id there, the e-mail and
whether that e-mail is verified. Which commerce customer that person is, the BFF decides.

## Two kinds of sign-in

- **A platform's own sign-in** (commercetools auth, mock auth) keeps its accounts in the commerce platform. Its
  descriptor `requires` that commerce, so setup refuses it with any other one, and at sign-in it may hand the
  platform's customer over (`handover` in `SignInResult`), the guest's cart taken along.
- **Any other sign-in** is linked by its identity, in `apps/bff/src/features/auth/customer-link.service.ts`: the
  customer with external id `<provider>|<subject>`, else the customer with that verified e-mail (the external id is
  attached), else a new customer. An unverified e-mail is refused. The guest's cart then becomes the customer's
  (`adoptGuest`). From then on commerce acts for that customer through the commerce session (`COMMERCE_SESSION_TOKEN`).
  The commerce integration does the finding and creating in its `CustomerLinkService`.

A handover from a sign-in that does not require the configured commerce is ignored and logged.

## The guest's cart

- **At sign-up**, a platform's own sign-up gives the new account a copy of the guest's carts, for its first sign-in on
  any device: commercetools makes it with the new customer's own token, the mock in its store. The guest keeps their
  cart and wishlist until they sign in. A copy that fails is logged and leaves the sign-up standing. Any other sign-up
  has no commerce customer yet: the guest's cart is adopted at the first sign-in on that device.
- **Between sign-up and sign-in**, the copy stays as it was made: a line the guest removes or lowers meanwhile is back
  at the first sign-in on that device, at the copy's quantity, as the rule below keeps the higher one.
- **At every sign-in**, the guest's lines join the account's active cart of the same store and currency by the one rule
  `mergeGuestCart` in `@core/integration-kit`: each cart's lines of a product and variant are added up, and the higher
  of the two totals is kept, never the two carts added together, so the copy made at sign-up and the guest's own cart
  make one line. `adoptGuest` and the mock apply the function. The commerce contract
  (`@core/integration-kit/testing`) checks it.
- **The exception is commercetools' own sign-in**: it merges by the same quantity rule
  (`MergeWithExistingCustomerCart`), but only the guest's and the account's latest carts, and only when both have the
  same store and currency. A guest cart it does not merge becomes the account's beside its own, so the account can
  end up with two active carts in one store: see "Carts and orders" in the
  [commercetools README](../integrations/commercetools/commerce/README.md#configuring-stores-and-shipping-destinations).
- **Only lines join** an account cart that already exists: the guest cart's discount codes, cart fields and addresses
  stay behind, as in commercetools' own merge. A guest cart the platform refuses to merge (a line no longer sold, say)
  becomes the customer's as it is, beside their cart, so it never blocks the sign-in.

## Switching

```bash
npm run use auth <integration>
```

Leaving the `auth` line out of the shop config (`npm run use auth none`) runs the shop for guests only: the storefront
shows no sign-in, sign-up or account link, checkout goes straight to billing, and the sign-in, sign-up, password and
account pages answer 404. The BFF tells the storefront through `GET /bff/store-config` (`signIn`). A sign-in SHOPin
has no package for is a new package `integrations/<vendor>/auth`: its port (`Port<'auth'>`, `getAuthServices()`)
serves the services in `AllAuthServices` (`core/contracts/src/core/data-source-interfaces.ts`).
`integrations/mock/auth` is the smallest one to start from, but it is the mock's own sign-in. In a copy for an outside
sign-in:

- drop `mock: true` from the descriptor: with it the BFF does not start in production;
- drop `requires` from the descriptor: without it, the sign-in is linked as above and works with any commerce whose
  `CustomerLinkService` finds and creates customers;
- drop `@integrations/mock-core` (another vendor's core, which the boundary lint refuses) and its module: accounts
  live at your provider;
- send no `handover`: the BFF ignores it from a sign-in that does not require the configured commerce;
- report `emailVerified` as your provider knows it: the BFF links by e-mail only when it is verified;
- throw from `logout` when the provider did not revoke the tokens (the BFF logs it and signs the shopper out anyway),
  and throw `UnauthorizedException` from `refreshToken` when it refuses the token (the BFF ends the session);
- answer `externalId`, `<provider>|<subject>`, from `resetPassword`: the BFF then ends that person's sessions on every
  device, and never sends it to the browser. [Sessions](sessions.md) has the whole model.
