# Sessions

How a shopper's session starts, how long it lasts, and how it is ended on the server.

## The model

The BFF holds no session state. A session is one cookie, `session`: `HttpOnly`, `Secure`, `SameSite=Strict`, and
encrypted with `JWT_ENCRYPTION_KEY` in a way that also detects a change (A256GCM). It holds the sign-in's tokens, the
linked customer, and the sign-in's id and start time. A tampered or unreadable one is deleted, and the shopper is signed
out. The code is `apps/bff/src/common/token-management/token-storage.service.ts`.

A cookie can be copied, so clearing it in the browser does not end the session. Something on the server has to refuse
the copy. What does depends on the sign-in ([the two kinds](swapping-sign-in.md#two-kinds-of-sign-in)):

| Sign-in                                      | What refuses an ended session                                                                                                 |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| The platform's own (commercetools, the mock) | The platform refuses the access and refresh token the session held, revoked at sign-out. The mock ends the whole session      |
| An outside identity provider                 | The BFF: it asks the commerce platform for the customer's list of ended sessions, as commerce never sees the provider's token |

An outside sign-in is therefore not fully stateless: each signed-in request to the customer, cart, order, payment and
wishlist routes makes one read at the commerce platform. When that read fails, the request fails and the cookie stays.
The list is behind two methods of the commerce port's `CustomerLinkService`, `endSessions` and `isSessionEnded`;
commercetools keeps it as one Custom Object per customer (container `shopin-ended-sessions`). A commerce platform that
can't store such a list needs a store of its own for it, behind the same two methods.

## What ends a session

| Event                               | The platform's own sign-in                                                     | An outside sign-in                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Sign-out                            | The tokens this session holds are revoked; the mock ends the whole session     | The provider's tokens are revoked, and this session goes on the list                                                         |
| Password change in the shop         | Every session of the customer                                                  | Every session, if the customer has a password at the commerce platform (below)                                               |
| Password reset through the shop     | Every session of the customer                                                  | Every session, when the integration's reset answers `externalId`                                                             |
| Password reset at the provider only | Does not apply                                                                 | The BFF does not hear of it: the session ends when its access token runs out, if the provider then refuses the refresh token |
| Maximum lifetime                    | `SESSION_MAX_LIFETIME_HOURS` after the sign-in, 30 days unless set (1 to 4800) | The same                                                                                                                     |

- **Sign-out always works in the browser.** The cookies are cleared even when a step on the server fails; the BFF logs
  `Revoking the tokens at sign-out failed` or `Ending the session at sign-out failed`. A copied cookie may then work
  until the maximum lifetime.
- **A limit on commercetools:** it [does not document](https://docs.commercetools.com/api/authorization) whether revoking
  a refresh token also ends other access tokens issued from it. Such a token may stay valid until it expires, 48 hours by
  default; the maximum lifetime is the outer limit.
- **The lifetime counts from the sign-in**; using the shop does not extend it. A wrong value stops the BFF at start.
  After it the shopper is a guest, and finds their cart again after signing in. Guests have no maximum lifetime.
- **A new password at commercetools ends the other devices with a short delay:** commercetools calls the invalidation
  [eventually consistent](https://docs.commercetools.com/api/customers-apis-overview) and names no duration.
- **With an outside sign-in on commercetools, a password change in the shop** works only for a customer that has a
  commercetools password (an account from before it was linked), and changes that one, not the provider's. For any other
  customer it fails, and no session ends. The reset through the shop is the way to change the provider's password.
- **On commercetools, a password change uses the reset flow**, the only one documented to end tokens. It sends messages
  a shop may mail on, and does not cover customers limited to specific stores: see
  [Password change](../integrations/commercetools/commerce/README.md#password-change).

## Several BFF instances

No shared store and no sticky sessions are needed. Every instance needs:

- the same `JWT_ENCRYPTION_KEY` (a new one signs everyone out), `JWT_SIGNING_KEY` (it signs the payment cookie) and
  `SESSION_MAX_LIFETIME_HOURS`;
- the same `CSRF_TOKEN_ENCRYPTION_KEY` and `CSRF_TOKEN_SIGNING_KEY`: with different ones, a token issued by one instance
  is refused by another with a 403;
- a synchronised clock: start times written by one instance are compared by another.

The mock keeps its sessions in the memory of one BFF, so it runs on one instance only.

SHOPin ships no Redis store. A project that wants to list sessions, or to spare an outside sign-in the read per request,
can keep the ended sessions in Redis later, behind the same two methods. If Redis is then down, either every signed-in
request fails or ended sessions work again: choose which.
