# @demo/data-source-header-reader

⚠️ **DEMO ONLY** — For demonstration only; not for production.

`readSelection` gives the BFF the visitor's choice of integrations from the `X-Integrations` header, which the storefront's proxy sends. The BFF checks it, and serves the shop config's defaults when a choice cannot work.

Only with the demo on (`npm run use demo`) does setup wire it: see [demo/README.md](../README.md#how-it-is-wired).

## Removal

See [demo/README.md](../README.md) for removal steps.

## License

OSL-3.0 — see [root LICENSE](../../LICENSE).
