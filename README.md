# SHOPin storefront accelerator

[![License: OSL-3.0](https://img.shields.io/badge/License-OSL--3.0-blue.svg)](https://opensource.org/licenses/OSL-3.0)
[![Build Status](https://github.com/creativestyle/shopin/actions/workflows/ci.yml/badge.svg)](https://github.com/creativestyle/shopin/actions)

A storefront you build your shop from: a Next.js storefront (catalog, search, cart, checkout, customer account, CMS pages) that talks to one NestJS Backend for Frontend (BFF), which serves each part (commerce, search, CMS, payment, sign-in) from the integration the shop config names. It ships integrations for commercetools, Algolia and Contentful, and a mock of each part that runs with no account. **[Turborepo](https://turbo.build/repo)** orchestrates the monorepo: builds, tasks, and caching across all apps and packages.

## Features

- **BFF + storefront** — Clear separation between API gateway (NestJS) and frontend (Next.js App Router). Suits any e-commerce or CMS backend you wire behind the BFF.
- **Pluggable data sources** — Switch backends (e.g. e-commerce API, mock) and optionally attach a CMS for pages and layout. SHOPin ships with one integration set; you can add or replace integrations.
- **Turborepo** — [Turborepo](https://turbo.build/repo) orchestrates builds, tasks, and caching across the monorepo. Shared packages for contracts, i18n, config, and tooling.
- **Demo tooling** — Optional data-source selector and mocked flows for development; safe to remove for production.
- **Documentation** — [docs/](docs/README.md) for extending, replacing a platform, sign-in and upgrading; [Storybook](apps/storybook/README.md) for UI components, [Typedoc](apps/typedoc/README.md) for API docs.

## Quick start

**Prerequisites:** Node.js ≥ 24 and npm ≥ 11.11 (`engines` in [package.json](package.json)).

The first 10 minutes: steps 1–3 run the whole shop on the mock, no account needed. Open the storefront, put a product in the cart and check out (the mock payment page confirms it), then switch one part to a real platform: put its credentials in `.env` (the names are in [.env.example](.env.example)) and run `npm run use <category> <integration>`, e.g. `npm run use cms contentful` (its demo content links to products and categories of the commercetools demo project, which [the mock doesn't hold](integrations/contentful/demo/README.md)). [docs/](docs/README.md) covers what comes after.

1. **Clone and install**

   ```bash
   git clone <repository-url>
   cd shopin
   npm ci
   ```

2. **Environment** — Copy the template and set required values (see [.env.example](.env.example) for descriptions):

   ```bash
   cp .env.example .env
   ```

   Minimum for local dev: BFF URLs (with `/bff`), `FRONTEND_URL` and the four BFF security keys (JWT/CSRF); the committed shop config runs on the mock. Commercetools, Contentful and Algolia credentials are needed only once the shop config chooses them. See the table in [.env.example](.env.example). Credentials go in `.env`: variables exported in your shell don't reach the turbo tasks (`dev`, `start:local`, `e2e`).

3. **Setup and run**

   ```bash
   npm run setup
   npm run dev
   ```

   - **Storefront:** http://localhost:3000
   - **BFF API:** http://localhost:4000 — Swagger: http://localhost:4000/api (not served when `NODE_ENV=production`)
   - **Storybook:** http://localhost:6006
   - **Typedoc:** http://localhost:5000

   Setup runs `npm` and `npx` directly: it works on macOS and Linux; on Windows, use WSL.

## Project structure

| Area                  | Description                                                                                                                                                  | README                                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **apps/bff**          | NestJS BFF (API gateway, auth, cart, content, products).                                                                                                     | [apps/bff/README.md](apps/bff/README.md)                                                                                                                                             |
| **apps/presentation** | Next.js storefront (App Router).                                                                                                                             | [apps/presentation/README.md](apps/presentation/README.md)                                                                                                                           |
| **apps/storybook**    | UI component documentation and playground.                                                                                                                   | [apps/storybook/README.md](apps/storybook/README.md)                                                                                                                                 |
| **apps/typedoc**      | Generated TypeScript API documentation.                                                                                                                      | [apps/typedoc/README.md](apps/typedoc/README.md)                                                                                                                                     |
| **core/contracts**    | **Shared interfaces, types, and Zod schemas** consumed by apps and integrations (API contracts, request/response shapes).                                    | [core/contracts/README.md](core/contracts/README.md)                                                                                                                                 |
| **core/** (other)     | i18n, logger, ESLint/Prettier/TypeScript configs.                                                                                                            | See each package in `core/`                                                                                                                                                          |
| **config/constants**  | Shared constants and types (data source, auth, i18n).                                                                                                        | [config/constants/README.md](config/constants/README.md)                                                                                                                             |
| **integrations/**     | By vendor and by category: commercetools (core, commerce, auth, bootstrap), algolia (search), contentful (cms, demo), mock (core, commerce, cms, psp, auth). | [contentful](integrations/contentful/cms/README.md), [contentful-demo](integrations/contentful/demo/README.md), [commercetools](integrations/commercetools/commerce/README.md), etc. |
| **demo/**             | Optional demo packages (data-source selector, demo notice, sample tracking tags). Can be removed for production.                                             | [demo/README.md](demo/README.md)                                                                                                                                                     |

## Scripts

| Script                       | Description                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `npm run setup`              | Check `config/shop/shopin.config.ts`, install only its integrations.               |
| `npm run use <cat> <name> …` | Switch categories' integrations in the shop config (checked together), then setup. |
| `npm run config:check`       | Fail when setup would change a file or an unconfigured integration is installed.   |
| `npm run dev`                | Start all development servers (presentation, BFF, Storybook, Typedoc).             |
| `npm run build`              | Production build for apps.                                                         |
| `npm run test`               | Run the apps' and scripts' tests (vendor and demo tests: see below).               |
| `npm run integrations:check` | Type-check, lint and test every installed integration and demo package.            |
| `npm run lint`               | Lint the codebase, as CI does: warnings fail, no file is changed.                  |
| `npm run lint:fix`           | Lint the workspaces and repair what ESLint can.                                    |
| `npm run lint:boundaries`    | Integration import boundaries across the repo (part of `npm run lint`)             |
| `npm run format`             | Format the codebase.                                                               |
| `npm run check-types`        | Type-check TypeScript.                                                             |
| `npm run check-dependencies` | `npm audit --audit-level=critical`.                                                |
| `npm run start:local`        | Run production builds locally (run `npm run build` first).                         |

**Git hooks** — before a commit, lint-staged runs Prettier on the staged JSON, CSS and Markdown files, and, in each workspace that has a `.lintstagedrc`, ESLint with `--fix` and Prettier on the staged `.js`, `.ts` and `.tsx` files. Then `npm run format`, `npm run check-types` and `npm run test` run, not limited to the staged files. `commit-msg` checks the message format (`<type>(<scope>): <summary>`).

**Performance budgets** — CI fails on a client chunk or a page's first-load JavaScript over its budget, and runs Lighthouse on the shop build; see [test/e2e/README.md](test/e2e/README.md#performance-budgets). Per-route bundle breakdown: `npm run analyze -w @apps/presentation`.

**Contentful demo state** — `npm run demo-data -w @integrations/contentful-demo` loads the content model and demo content into an empty Contentful space; see [integrations/contentful/demo](integrations/contentful/demo/README.md).

## Vendor and demo tests

Each integration's tests live in its package and run on `node:test`. The commerce contract (`commerceContract` in
[core/integration-kit/src/testing.ts](core/integration-kit/src/testing.ts)) runs against every commerce integration:
the whole suite against the mock, its catalog part (`commerceCatalogContract`) against commercetools through a fake API.
The payment contract (`paymentContract`, same file) runs against the mock payment integration. The timeout check
(`hungCallContract`, same file) runs once per call type against an integration's client: today commercetools'.

- **CI** ("Integrations (mock)") runs `npm run integrations:check` with the committed config: the mock integrations,
  the contract against the mock, and the demo's tests.
- **Locally**, install the other vendors, then check them all:

  ```bash
  npm run use demo                     # every integration of each configured category
  npm run use search algolia commerce commercetools auth commercetools   # Algolia: no search line; needs commercetools
  npm run integrations:check           # names what is not installed, with the line that installs it
  ```

  Both change `config/shop/shopin.config.ts` and what setup writes; restore them before you commit
  (`npm run use demo off`, then the lines you changed).

- **Against a real commercetools project**, record the contract's calls once and replay them offline:
  both need commercetools commerce installed (restore the config afterwards, as above).

  ```bash
  npm run use commerce commercetools auth commercetools   # installs commercetools commerce; auth must match
  npm run contract:record -w @integrations/commercetools-commerce
  npm run contract:replay -w @integrations/commercetools-commerce
  ```

  Recording reads the credentials from `.env`, makes the catalog and store-config reads (the store, the project)
  against the first category of the navigation that lists a product, and writes `integrations/commercetools/commerce/.recordings/contract.json`, which git ignores: never
  commit it. The token
  exchange and all headers are left out, and a recording that holds a credential or personal data (names, e-mail
  addresses, addresses, phone numbers, customer and anonymous ids) is refused: nothing is written.
  Recording and replay read the stores from `COMMERCETOOLS_STORE_KEYS` in `.env` (e.g. `en-US:us-store`), not from
  the shop config's `storeKeys`: set it before `npm run contract:record -w @integrations/commercetools-commerce`.

## Adding a new locale

[`config/locales.json`](config/locales.json) is the single source of truth: each language, by its RFC 5646 tag, with its URL prefix, display name and currency. The first entry is the default. Adding an entry enables it across routing, language switcher, BFF header parsing, currency formatting, and hreflang alternates.

```json
{
  "en-US": { "urlPrefix": "en", "nativeName": "English", "currency": "USD" },
  "de-DE": { "urlPrefix": "de", "nativeName": "Deutsch", "currency": "EUR" }
}
```

`urlPrefix` must be unique across all locales. After editing it, rebuild `@config/constants` (`npm run build -w @config/constants`), then also:

1. **commercetools** — create or designate a Store in the Merchant Center with the language, its currency and countries, and give its key for the new language in the shop config's `storeKeys` (e.g. `'fr-FR': 'fr-store'`), else in `COMMERCETOOLS_STORE_KEYS`; a language with neither stops the BFF at start. See [`integrations/commercetools/commerce/README.md`](integrations/commercetools/commerce/README.md).
2. **Translations** — add `core/i18n/{locale}.json`, then import it and add it to the maps in `apps/bff/src/features/i18n/i18n.service.ts` and `apps/presentation/lib/maintenance.ts`. With the mock commerce integration, also add the language to `integrations/mock/commerce/src/services/store-config.service.ts`, `integrations/mock/commerce/src/generators/shopin-search-catalogue.ts` and `integrations/mock/commerce/src/generators/shopin-category-tree.ts`.
3. **Algolia** _(if used)_ — add the language to `LANGUAGES` and its currency to `CURRENCY_MAP` in `integrations/algolia/search`, then run the sync again (`npm run sync -w @integrations/algolia-search`).
4. **Contentful** _(if used)_ — ensure CMS content is translated for the new locale.

## How integrations work

The architecture aims to keep **core, BFF, and presentation as platform-agnostic as possible**. Only the **integrations** (in `integrations/`) hold platform-specific logic and data; they talk to a given e-commerce API, CMS, or mock, and **map** that data into the shared, agnostic types from [core/contracts](core/contracts/README.md). Each integration implements the same contract interfaces: it fetches or writes in the backend’s format, then returns or accepts the shared types (Zod schemas and TypeScript types). The shop config (`config/shop/shopin.config.ts`) names the integration of each category chosen with `npm run use` (only with `demo: true` does it keep several, the first the default, and can a request pick another through the `X-Integrations` header), and the BFF exposes a **single API** to the frontend. The **presentation** app only talks to the BFF and stays agnostic of the backend. To add a new backend: write an integration package that fulfils the contract ([docs/adding-a-commerce-platform.md](docs/adding-a-commerce-platform.md)), name it in the shop config and run `npm run setup`, which wires it into the BFF; extend contracts only if the domain requires it.

What the storefront itself needs from an integration comes from two package entries, wired by `npm run setup`: `./images`, the image hosts it serves with their loader (client components read them; an image on a host no integration declares loads through the shop's image CDN if its host is allowed, else as given, unoptimised: [docs/extension-points.md](docs/extension-points.md#images)), and a CMS's `./preview` (server only: which origins may frame preview pages, and how `/api/draft` reads its preview link if not `?secret=&slug=&locale=`; without one, `/api/draft` answers 404). With several CMSes (demo), the preview is the default CMS's. The mock CMS takes its preview origins from `MOCK_CMS_PREVIEW_ORIGINS`. Rich text arrives in SHOPin's neutral format: each CMS integration maps its own into it.

### Missing variables and wrong credentials

- **A required variable unset or empty:** the BFF does not start, and names the variable; `npm run setup` names it first. In a demo (`demo: true`), an integration without its variables is left out instead, and its category's other integration (e.g. the mock) serves. `GET /bff/capabilities` lists it under `leftOut` (category → ids), and the storefront's `/setup` page shows it as not configured.
- **Wrong credentials:** at start each integration asks its platform once (commercetools, Contentful, Algolia). A rejected one makes its category **unavailable**: `GET /bff/capabilities` lists it under `unavailable` with the reason `credentials-rejected`, its requests answer 503 with the code `<category>-unavailable`, and sign-out still works. Fix the credentials and restart the BFF. A platform that does not answer at start is no rejection: the BFF logs a warning and serves it. A wrong Algolia application id is such a case (it names hosts that do not answer), so it shows only as that warning at start.
- **Check a running BFF:** `node scripts/checks/bff-capabilities.mjs [<bff-url>]` (default `http://localhost:4000/bff`) prints what serves each category and fails on an unavailable one; in a demo it also prints each left-out integration (`left out: <category> <id> (variables unset)`) without failing. Run it after each deployment. It checks the shop config's defaults (the deployed shop); in a demo, the integrations a visitor may choose instead are not checked.

## Synthetic traffic

Uptime probes, E2E runs and load tests send the header `x-synthetic-traffic: 1` (only the value `1` counts). The marker grants nothing: marked requests are rate-limited and logged like any other. It only tags them:

- **Logs:** the BFF's request line carries `"synthetic": true` (also for the storefront's per-user server calls, which pass the header on; its cached calls do not). The storefront's own per-request server log calls (such as the checkout guard's) use `getRequestLogger()` and carry it too; cached and ISR code keeps `logger`, since its lines serve many requests. Leave marked traffic out of SLO numbers and dashboards with a filter such as `jsonPayload.synthetic != true`. Any client can send the header, so use that filter only for availability and business numbers; security monitoring and alerts (failed sign-ins, rate-limit refusals, error spikes) keep marked traffic in.
- **Spans:** with `OTEL_EXPORTER_OTLP_ENDPOINT` set, every span of a marked request, in the BFF and in the storefront (server, render and fetch spans), carries the attribute `synthetic = true` (select traces with, e.g., `{ span.synthetic = true }`). Without it, tracing is off and nothing is exported. Exported spans carry no query strings, in their attributes or names, and no client address or user agent, like the request log.
- **Analytics:** the storefront sets the session cookie `synthetic_traffic=1` on a marked page request; while it is set, no consent-gated tag runs, so nothing reaches the data layer. The storefront (`proxy.ts`) sets it only on requests that reach it, so a CDN in front must bypass its cache for `x-synthetic-traffic` or vary on it.

The Playwright journey and smoke projects send the header on every request. An outside probe or load generator sends the header itself. Orders are never flagged by the header; see the commercetools README, "Synthetic orders".

## AI coding assistants

This repo ships with guidance for AI coding agents (Claude Code, Codex, Cursor, etc.):

- **[AGENTS.md](AGENTS.md)** — the in-repo source of truth for agents: stack, layout, commands, architecture, and conventions. Committed and read directly by supported tools.
- **Shared skills** — reusable agent skills are maintained separately in **[creativestyle/shopin-ai-tools](https://github.com/creativestyle/shopin-ai-tools)**. Install them with the [`skills` CLI](https://github.com/vercel-labs/skills):

  ```bash
  npx skills add creativestyle/shopin-ai-tools
  ```

  This installs each skill into the right per-tool directory (`.claude/skills/`, `.agents/skills/`, …). Those directories are git-ignored and local-only — re-run the command to pull updates instead of committing them.

## Documentation and community

- **[CONTRIBUTING.md](CONTRIBUTING.md)** — How to set up for development and submit changes.
- **[SECURITY.md](SECURITY.md)** — How to report vulnerabilities, what not to commit, which personal data SHOPin processes and the access each part needs.
- **License** — [OSL-3.0](LICENSE). See [LICENSE](LICENSE) for the full text.

---

Brought to life by<br/>
<a href="https://creativestyle.de" target="_blank" rel="noopener noreferrer"><picture><source media="(prefers-color-scheme: dark)" srcset="https://creativestyle.com/images/logos/creativestyle-logo-white-1x.png"><source media="(prefers-color-scheme: light)" srcset="https://creativestyle.com/images/logos/creativestyle-logo-1x.png"><img src="https://creativestyle.com/images/logos/creativestyle-logo-1x.png" width="211px"></picture></a>
