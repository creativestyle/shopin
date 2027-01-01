# @integrations/mock-bot-protection

Mock bot protection for the SHOPin storefront accelerator. It shows no challenge and stops no bot. No account, no
environment variables. Not for production.

- A request **without a token passes**, so the shop works as it is.
- A token that is sent must be one the mock issued: accepted once, for its action, within 2 minutes. Any try uses it up.
- **For tests:** `issueToken(action)` gives a token, in the process that verifies it.

A real vendor implements the same port: [Bot protection](../../../docs/extension-points.md#bot-protection).
