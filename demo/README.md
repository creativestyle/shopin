# Demo Workspace

⚠️ **DEMO ONLY** — This workspace contains optional demo packages for the SHOPin storefront accelerator. None of these packages are required for production.

The demo lets a visitor switch integrations per category at `/setup`, at once, without a rebuild or a restart. It exists only with the demo on: `npm run use demo` (then `npm run setup`); `npm run use demo off` turns it off.

## Packages

- **data-source-selector** — the `/setup` switcher: `buildRows` lists each category's installed integrations by the name and description their descriptors declare; a choice that cannot work is disabled with the reason, and one that needs another category switched says so. `IntegrationSelector` renders the rows and sets the `integrations` cookie.
- **data-source-header-reader** — `readSelection` for the BFF: reads the visitor's selection from the `x-integrations` header the storefront's proxy sends. The BFF checks it against what is installed and the pairings.
- **demo-disclaimer** — React modal dialog shown on first visit; warns visitors this is a sandbox with no real orders or payments. Stores acknowledgment in a cookie for 30 days. Copy is hardcoded (EN/DE) — no i18n changes needed.
- **mock-tracking-tags** — Mock analytics and marketing tags that only run once the visitor consents to that cookie category. They set identifier cookies (`_analytics_id`, `_mkt_id`) and push `window.dataLayer` events, with no real tracker behind them.

## How it is wired

`npm run setup` adds these packages to the apps only with the demo on, and writes what the apps use from them:

- `apps/presentation/lib/demo.generated.ts` — the demo components and what the switcher offers; `null` with the demo off (then `/setup` answers 404 and the notice and tags render nothing).
- `config/shop/src/integrations.generated.ts` — `readSelection`; `undefined` with the demo off, so no request can choose its integrations.

A shop build (demo off) therefore contains none of the demo. To drop the workspace altogether, turn the demo off, run setup, then delete `demo/` and the `@source '../../../demo/…'` lines in `apps/presentation/app/globals.css`.

## License

OSL-3.0 — see [root LICENSE](../LICENSE).
