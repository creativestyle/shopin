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
   (`SameSite=Strict`). The BFF clears the cookie, refuses an answer whose `state` is not the one this browser started
   with (400), and calls `complete`. The sign-in then goes on as a password sign-in does: the same session cookie,
   and the guest's cart becomes the customer's.

`complete` gets `link`, which answers the commerce customer the shop links the identity to. A social sign-in is linked
by the same rule as any other sign-in, with one difference: an unverified e-mail no customer has gets a new customer
instead of a refusal. An e-mail a customer already has is linked only when the provider verified it and the customer
confirmed it; otherwise the sign-in is refused with 409 (`ConflictException`). It is never linked, and a platform such
as commercetools keeps one customer per e-mail, so no second customer is made either. An outside sign-in returns the
identity and the BFF links it. A platform's own sign-in calls `link` first, signs that customer in and hands it over, so
the platform's guest session is taken over as at its password sign-in.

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
- `<FRONTEND_URL>/sign-in/social/<id>` registered at the provider as the redirect URI.

## The guest's cart

- **At sign-up**, a platform's own sign-up gives the new account a copy of the guest's carts, for its first sign-in on
  any device: commercetools makes it with the new customer's own token, the mock in its store. The guest keeps their
  cart and wishlist until they sign in. A copy that fails is logged and leaves the sign-up standing. Any other sign-up
  has no commerce customer yet: the guest's cart is adopted at the first sign-in on that device.
- **Between sign-up and sign-in**, the copy stays as it was made: a line the guest removes or lowers meanwhile is back
  at the first sign-in on that device, at the copy's quantity, as the rule below keeps the higher one.
- **At every sign-in**, the guest's lines join the account's active cart of the same currency by the one rule
  `mergeGuestCart` in `@core/integration-kit`: each cart's lines of a product and variant are added up, and the higher
  of the two totals is kept, never the two carts added together, so the copy made at sign-up and the guest's own cart
  make one line. commercetools' own sign-in asks for the same rule (`MergeWithExistingCustomerCart`); `adoptGuest` and
  the mock apply the function. The commerce contract (`@core/integration-kit/testing`) checks it.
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
