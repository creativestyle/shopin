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

## Cached pages

The home page and the content pages (`[...page]`, the CMS catch-all) are generated on their first request for each variant, locale and site, then served from the Next.js cache (ISR): a later request renders nothing and calls no BFF. The first request after the revalidate period (60 s, `DEFAULT_CONTENT_REVALIDATE_SECONDS` of the content fetch) still gets the cached page and regenerates it in the background; the request after it shows the change. A page older than `expireTime` (5 minutes) is rendered again before it is answered. Pages and the data they fetch are kept in each instance's memory only (`isrFlushToDisk` off), up to `cacheMaxMemorySize` (Next's default 50 MB, oldest dropped first; raise it for a shop with many pages).

- Nothing on them reads the request while rendering: no `headers()`, `cookies()`, `searchParams` or `useSearchParams()` in the pages, their layouts or the root `not-found`. Such a read answers 500 at runtime, on every page of the route; the build cannot show it, because it renders none of these pages. `npm run check:cached-routes` only checks that both routes are still set up for the cache (`generateStaticParams`, not forced to render per request), and the ISR specs catch a request-time read on the pages they open. What differs per visitor (signed-in state, cart and wishlist badges, consent, the draft banner) renders in the browser, and the language switcher reads the query when it is clicked.
- A content page asked for by another locale's slug (`/de/about-us`) answers with a page whose inline script moves the browser to this locale's address (`/de/ueber-uns`) before it is painted, keeping the query and hash: a cached server redirect would drop them. Without JavaScript it shows a link; its title says the page has moved and its canonical is the new address. The target must be a path on the same host, or the page answers 404.
- When the BFF fails (an error, 429 or 5xx) while a page is regenerated, the storefront reads the answer it stored last, however old, so a visited page keeps its content. Only the BFF's own 404 makes a content page "not found", and it wins over the stored answer: a page unpublished in the CMS answers 404 from the second request after the revalidate period. A content page first opened while the BFF fails answers 500 with a translated message and a retry, and is not cached; the home page shows its welcome note (docs/failure-modes.md).
- The proxy sends them, like every page, with `Cache-Control: private, no-cache, no-store`: the variant comes from a cookie, so no browser or CDN cache may keep a page by its URL. The cache is the storefront's own.
- A draft session bypasses them: the proxy routes content URLs into the `/preview` subtree, rendered per request.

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

## Learn more

- [Next.js Documentation](https://nextjs.org/docs)
- [Root README](../../README.md) for full monorepo setup

## License

OSL-3.0 — see [root LICENSE](../../LICENSE).
