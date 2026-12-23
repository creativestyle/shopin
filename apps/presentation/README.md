# @apps/presentation

Next.js (App Router) storefront UI for the SHOPin storefront accelerator. Renders product catalog, cart, checkout, auth, and CMS-driven pages; talks to the BFF for all e-commerce and content APIs.

## Environment Variables

The app reads env from the **repo root `.env`** (via `dotenv -e ../../.env` in scripts). Do not commit real values; use [root `.env.example`](../../.env.example) as the template.

Variables used by this app:

- **`NEXT_BFF_INTERNAL_URL`** — Server-side only. Base URL for the BFF including the `/bff` path (e.g. `http://localhost:4000/bff` or `http://bff:4000/bff` in Docker).
- **`NEXT_PUBLIC_BFF_EXTERNAL_URL`** — Client and SSR. Public BFF URL including `/bff` (e.g. `http://localhost:4000/bff`). Embedded at build time; set in CI/Docker when building.
- **`FRONTEND_URL`** — The storefront's origin. The BFF allows CORS for it alone. Without `SITE_URLS`, it is the one site the canonical and hreflang links, JSON-LD, `metadataBase`, Open Graph and the sitemap are built from; with neither set, pages omit canonical and hreflang links and the sitemap is empty. Without `SITE_URLS`, an invalid value stops the server at start with an error naming `FRONTEND_URL`, under the same rules as a `SITE_URLS` entry. Draft mode does not read it.
- **`SITE_URLS`** — Server-side only, optional. The sites one storefront serves, comma-separated, the first being the default (e.g. `https://shop.example,https://shop.example.ch`): each an `https:` origin, with a base path only when the whole storefront is served under that prefix (`http:` only for `localhost` and `127.0.0.1`), no user info, query or hash, no host listed twice. Each request gets the site whose host equals its `Host` header exactly (port included, case ignored), else the one equal to the first `x-forwarded-host` value, else the default. An invalid entry stops the server at start with an error naming `SITE_URLS` and the entry. **Deployment:** the ingress in front of the storefront must overwrite `x-forwarded-host` (never pass a client's value through), and any HTML cache in front of it must key on `Host`. Still bound to one host: BFF CORS allows only `FRONTEND_URL`, so client-side BFF calls from the other hosts need the BFF served same-origin (`/bff`); the mock payment provider returns to `FRONTEND_URL`.
- **`NEXT_DRAFT_MODE_HTTPS`** — `true` or `false`: whether the storefront is served over HTTPS. Unset or empty, it is `true` in production and `false` otherwise; any other value is ignored with a warning. With `true`, draft mode (`/api/draft`, `/api/draft/exit`) delivers the preview token via a `SameSite=None; Secure` cookie; with `false`, via the `?__pt=` URL param. Set `false` for a production build opened over plain HTTP on `localhost` or `127.0.0.1`: not every browser stores a `Secure` cookie there. A host other than `localhost` or `127.0.0.1` needs HTTPS: the BFF's cookies are `Secure`, so sign-in, cart and checkout fail without it, and an `http:` value in `SITE_URLS`, or in `FRONTEND_URL` when `SITE_URLS` is unset, stops the server at start. It is server config on purpose: request headers such as `x-forwarded-proto` can be spoofed. Draft redirects are path-only, so the editor stays on the host the CMS called; client-side BFF calls from a host other than `FRONTEND_URL` still need the BFF served same-origin (`/bff`), because BFF CORS allows only `FRONTEND_URL`.
- **`MAINTENANCE_MODE`**, **`MAINTENANCE_RETRY_AFTER`**, **`MAINTENANCE_BYPASS_SECRET`** — Maintenance mode, read at start (`lib/maintenance.ts`, `instrumentation.ts`): with `true`, every page answers 503 with `Retry-After` and a localized page; `?maintenance_bypass=<secret>` sets a 12-hour bypass cookie and redirects to the URL without it; a verified preview session, the payment return page, the order confirmation and the psp's own page pass. Point an HTTP health probe at a public file the proxy skips, such as `/apple-touch-icon.png` (see `matcher` in `proxy.ts`), or every instance reads as down. A value it cannot read stops `next start` with an error naming the variable (and the BFF refuses to start). See `.env.example`.
- **`STOREFRONT_REVALIDATE_SECRET`** — Shared with the BFF. It turns on the cache of product pages' data (`PRODUCT_PAGE_REVALIDATE_SECONDS`, tag `product-page:<locale>:<slug>`) and secures `POST /api/revalidate/products`, which the BFF calls after each order with each ordered product's slug per locale: the route expires those pages, and the ones under each product's own slugs (a tailored slug) read from the BFF, so a page opened after an order shows the stock after it. A read that fails other than with a 404 answers 503, and the BFF tries again. Next's default cache handler keeps expired tags in the memory of the process that got the call, so this holds for one storefront process only: several instances need a shared `cacheHandler`, or the others keep serving the stock from before the order. Without the secret the route answers 404 and product pages are read from the BFF on every visit, uncached. See `.env.example`.
- **`NEXT_DRAFT_MODE_SECRET`** — Used only when you use **draft/preview from a headless CMS**. It secures the `/api/draft` route: the CMS preview URL must include `?secret=<NEXT_DRAFT_MODE_SECRET>`. The same secret is used to sign the draft cookie so the BFF can verify it. Omit or leave empty if you do not use draft/preview. See [Draft session behaviour](#draft-session-behaviour).

The `bffFetch` utility uses the internal URL on the server and the public URL in the browser, so the BFF base URL is never exposed to the client. For the full list of env variables (the integrations', logging, etc.), see [.env.example](../../.env.example) and the [root README – Quick start](../../README.md#quick-start).

## Draft session behaviour

`/api/draft` starts a draft session that lasts up to an hour. While it is active:

- **Content, product and category URLs** render draft CMS content (product and category data stay published). The address bar keeps clean URLs; the proxy routes them into the internal `/preview` subtree.
- **App routes** (cart, checkout, account, search, sign-in and the other auth pages) render live data as usual.
- **The draft banner** shows on every storefront page. A non-HttpOnly `preview_active` cookie drives it; that cookie is only a UI hint, never a credential. Inside the CMS live-preview iframe the banner hides its exit link.
- **Editors leave** through the banner's "Exit preview" link (`/api/draft/exit`), which clears both cookies and returns to the published version of the current page.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to optimize and load [DM Sans](https://fonts.google.com/specimen/DM+Sans) from Google Fonts (see `app/layout.tsx`).

## Cookie consent

`features/cookie-consent` stores the visitor's choice per category (`analytics`, `marketing`) in the `cookie_consent` cookie. It ships with no trackers of its own. The demo store's mock tags come from `@demo/mock-tracking-tags`, which is removed together with the demo workspace.

To add a real tag (e.g. Google Tag Manager, Meta Pixel), render it from a client component in `app/[variant]/[locale]/layout.tsx` behind the category it belongs to:

```tsx
'use client'
import Script from 'next/script'
import { ConsentGate } from '@/features/cookie-consent/consent-gate'

export function AnalyticsTag() {
  return (
    <ConsentGate category='analytics'>
      <Script
        id='gtm'
        src='https://www.googletagmanager.com/gtm.js?id=GTM-XXXX'
      />
    </ConsentGate>
  )
}
```

- `useConsentGate(category)` returns the same flag when you need it outside JSX.
- When a visitor withdraws a category, the page reloads, so a tag that has already run stops tracking.
- List every cookie the tag sets in your cookie policy, and delete those cookies once the stored choice has been read (`isReady` from `useConsent()`) and the category isn't consented, like `@demo/mock-tracking-tags` does. Before `isReady` the choice is still unknown, so deleting then would wipe a consented visitor's cookie on every load.

## Reduced motion

When the visitor's system asks for reduced motion (`prefers-reduced-motion: reduce`), a rule in `app/globals.css` ends every CSS animation as it starts, looping ones included, and turns off transitions and smooth CSS scrolling: dialogs, drawers, sheets, accordions, global messages and carousels show, hide and move without animating. Animations still run, for 1 ms, because Radix removes a closed dialog or accordion only on `animationend`. The rule does not reach scripts or SVG animations; for scripts, `lib/reduced-motion.ts` reads the setting:

- A script that scrolls passes `preferredScrollBehavior()` as the `behavior` of `scrollTo()` or `scrollIntoView()`, never `'smooth'` itself.
- A script that animates (`element.animate()`, `requestAnimationFrame`) or starts a video checks `matchesReducedMotion()`, or `usePrefersReducedMotion()` while rendering, and leaves the motion out.
- An SVG animation (`<animate>`, `<animateTransform>`) keeps running. The loading spinner relies on that on purpose: its CSS spin stops, but the arc in `public/loader.svg` keeps turning, because a loader that stands still reads as a progress ring stuck part way.

`test/e2e/journeys/accessibility/reduced-motion.spec.ts` emulates the setting: nothing a dialog, drawer, sheet, accordion, global message or carousel sets moving may run longer than 0.01 s, and without the setting each still animates. It sees what moves through `document.getAnimations()` and scroll events, so it cannot see an SVG animation.

## Learn more

- [Next.js Documentation](https://nextjs.org/docs)
- [Root README](../../README.md) for full monorepo setup

## License

OSL-3.0 — see [root LICENSE](../../LICENSE).
