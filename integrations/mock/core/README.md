# @integrations/mock-core

What the mock parts ([commerce](../commerce/README.md), [auth](../auth/README.md)) share. It has no category and no
port of its own, and it imports none of the parts.

- The in-memory customers, sessions and tokens (`mock-session-store.ts`) and `MockSessionService`, which resolves the
  caller's session from the BFF access token. `requireCustomer` answers `CustomerGoneError` for a customer the back
  office deleted (`deleteCustomer`) or blocked (`blocked`); an id the store merely lost (a BFF restart, an eviction) is
  no customer session, so the shopper is signed out here only. `endCustomerSessions` ends every session of a customer.
- `onSignIn` / `signedIn`: mock commerce registers what moves from a guest to the customer at sign-in (carts,
  orders); mock auth calls `signedIn` after a successful sign-in.
- `onSignUp` / `signedUp`: mock commerce registers the copy of the guest's carts for a new account; mock auth calls
  `signedUp` after a sign-up from a guest session, which stays a guest's.
