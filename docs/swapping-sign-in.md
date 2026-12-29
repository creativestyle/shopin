# Swapping the sign-in

Sign-in is the `auth` category: an integration that signs shoppers up, in and out, and resets passwords. It answers
with an `Identity` (`core/contracts/src/auth/identity.ts`): the provider, the person's stable id there, the e-mail and
whether that e-mail is verified. Which commerce customer that person is, the BFF decides.

## Two kinds of sign-in

- **A platform's own sign-in** (commercetools auth, mock auth) keeps its accounts in the commerce platform. Its
  descriptor `requires` that commerce, so setup refuses it with any other one, and at sign-in it may hand the
  platform's customer over (`handover` in `SignInResult`), the guest's cart taken along.
- **Any other sign-in** is linked by its identity, in `apps/bff/src/features/auth/customer-link.service.ts`: the
  customer with external id `<provider>|<subject>`, else the customer with that e-mail when both the provider and the
  customer verified it (the external id is attached), else a new customer. An unverified e-mail is refused, except
  from a social provider (below). The guest's cart then becomes the customer's (`adoptGuest`). From then on commerce
  acts for that customer through the commerce session (`COMMERCE_SESSION_TOKEN`). The commerce integration does the
  finding and creating in its `CustomerLinkService`.

A handover from a sign-in that does not require the configured commerce is ignored and logged.

## Social sign-in

An auth integration may offer social providers (Google, Apple and the like) through `socialSignInService` in
`AllAuthServices`: the providers it declares (`providers`: an id, the name shown and maybe a logo), `start` and
`complete`. The BFF lists them in `GET /bff/store-config` (`socialProviders`), and sign-in and sign-up show
"Continue with <name>" for each; with none declared, or without the service, no button shows. commercetools' own
sign-in declares none. The mock offers a test provider (see its README).

The flow is an OAuth 2.0 / OpenID Connect redirect:

1. The storefront asks `POST /bff/auth/social/<id>/start`. The BFF makes a random `state` and the redirect URI
   `FRONTEND_URL` + `/sign-in/social/<id>` (`SOCIAL_SIGN_IN_RETURN_PATH`), and calls `start`. It keeps the state, the
   redirect URI and the integration's `verifier` (a PKCE verifier or nonce, if it gives one) in an encrypted cookie
   for ten minutes, and answers the provider's page. A path there is relative to the BFF's own URL, for a page the
   integration serves on the BFF.
2. The provider sends the shopper back to the storefront's return page with its answer in the query.
3. The return page sends the whole query to `POST /bff/auth/social/<id>/complete`. That request comes from the
   storefront's own page, so it carries the session cookie, which a redirect from the provider's site would not
   (`SameSite=Strict`). The BFF refuses an answer whose `state` is not the one this browser started with (400) and
   leaves the started sign-in waiting for its own answer; the matching answer clears the cookie, so it signs in once.
   The sign-in then goes on as a password sign-in does: the same session cookie, and the guest's cart becomes the
   customer's.

`complete` gets `link`, which answers the commerce customer the shop links the identity to. An outside sign-in returns
the identity and the BFF links it. A platform's own sign-in calls `link` first, signs that customer in and hands it
over, so the platform's guest session is taken over as at its password sign-in. A social sign-in is linked by the same
rule as any other sign-in, with two differences:

- **An unverified e-mail address no customer has gets a new customer** instead of a refusal. The address is never
  stored on it: whoever owns it must stay free to sign up with it, and an account holding it would be theirs after a
  password reset, with the first person still signing in through the provider. The customer gets a stand-in address
  instead, `<first 40 hex digits of the SHA-256 of the external id>@unverified.invalid` (`.invalid` is reserved and
  never delivers). Being derived from the external id, two first sign-ins at once collide on it, and the second finds
  the first one's customer. The BFF answers such a customer without an address (`email: ''`), so the storefront shows
  none and checkout asks for one, as for a guest; an order takes the address typed at checkout. The BFF refuses a
  sign-up with a stand-in address and sends no password reset or confirmation to one. In the commerce platform's back
  office (Merchant Center on commercetools) the merchant sees the customer with the stand-in address, unverified, the
  provider's id as external id and, on commercetools, the `ExternalAuth` mode: it has no password. The same person
  keeps signing in to that account, also once the provider has verified the address; adding a proven address to it
  is not built yet.
- **An address a customer already has is never linked unless both sides verified it** (the provider the address, the
  customer their account); otherwise the sign-in is refused with 409 (`ConflictException`), and no second customer is
  made for the address. The issue asked for a new customer here; a shopper who already has an account would then land
  in an empty second one, so the shop refuses and asks them to sign in the way they did before.

`socialSignInContract` from `@core/integration-kit/testing` checks a port's providers and, for each, a sign-in
whose e-mail the provider verified and one whose it did not. Each must report `emailVerified` as the provider does,
give the account the same subject at its next sign-in, and refuse an answer used once already.

An integration for a real provider needs:

- the provider's client id and secret (env, marked `secrets`);
- `start`: the authorization URL with the redirect URI, `state`, a PKCE challenge and a nonce; the verifier and
  nonce as `verifier`;
- `complete`: the code exchanged at the token endpoint with the verifier; the ID token's signature, issuer,
  audience, expiry and nonce checked; the identity from its `sub`, `email` and `email_verified`; and tokens the BFF
  can keep and refresh through `refreshTokenService`;
- `<FRONTEND_URL>/sign-in/social/<id>` registered at the provider as the redirect URI. The return page reads the query
  only. A provider that answers with a POST (Sign in with Apple does, `response_mode=form_post`, as soon as it is asked
  for the name or the address, and accepts no `localhost` redirect URI) needs a route of its own on the BFF registered
  as its redirect URI: it takes the POST, answers 303 to the `redirectUri` it was given with `code`, `state` or `error`
  in the query, and the integration exchanges the code with the URI it registered. Apple's `user` field is unsigned
  and comes only at the first authorization: take the name from it at most, the address and `email_verified` from the
  ID token;
- the confirmation link going out by e-mail only (issue #750). Until then, offer no real provider in a shop with
  password accounts.

Social sign-in works on one site: the redirect URI is on `FRONTEND_URL`, so a shopper on another host of `SITE_URLS`
returns to a host without their cookies.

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
- offer social providers through `socialSignInService`, or leave it out (see "Social sign-in").
