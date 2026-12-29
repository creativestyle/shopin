# Deploying the demo

The hosted demo store builds this repository with the demo on. Its deploy configuration lives in a separate
deployment repository that pulls this one in, prunes it per app (`turbo prune`) and copies its own override files
over the storefront before building. These notes are what each deploy needs from this repository's side.

> **Checked:** not yet. These notes are written from this repository and the deployment setup's description; a real
> deploy following them, with the check in step 4, still has to confirm them.

1. **Demo on before pruning.** Run `npm run use demo` in the checkout the deploy builds, before `turbo prune`. The
   committed shop config has the demo off, so a pruned tree without this step carries no demo package and none of
   the other integrations the provider switch offers. `npm run use demo` writes the config, the workspaces and the
   apps' dependencies; prune and `npm ci` then work from those.
   Before that command, add `allowDemoInProduction: true,` below the `demo` line of `config/shop/shopin.config.ts`:
   the demo's BFF runs with `NODE_ENV=production` (step 3) and does not start without it. `npm run use demo` keeps the
   key but never sets it. With GNU sed:

   ```bash
   sed -i 's/^  demo: .*/&\n  allowDemoInProduction: true,/' config/shop/shopin.config.ts
   ```

2. **Re-derive the overrides from this release.** The deployment replaces `apps/presentation/next.config.ts` (base
   path, build worker, image hosts) and `apps/presentation/app/layout.tsx` with its own copies. Each deploy of a new
   release starts those copies again from this release's files and applies the deployment's changes on top: a stale
   copy silently drops what changed here, such as image hosts setup now writes to
   `apps/presentation/lib/images.generated.ts`, or a provider added to the root layout. The `next.config.ts` copy keeps
   `images.remotePatterns: []` and the `import './lib/image-loader'` line, so remote images never go through Next's
   optimizer and a malformed `NEXT_PUBLIC_IMAGE_CDN_*` setting stops the build. The commercetools sample images (on
   `storage.googleapis.com`, a host every public bucket shares) stay unoptimised, served as they are.
   The root layout no longer sets `metadataBase`, Open Graph or Twitter: the locale layout
   (`apps/presentation/app/[variant]/[locale]/layout.tsx`) sets them per site, so the `app/layout.tsx` copy drops them.
3. **Build** each app as in CI (`npm ci`, `npm run setup`, the build), with the environment the configured
   integrations name in their descriptors (`env`); `npm run config:check` before the build catches a tree that is not
   what the config asks for. Run the BFF with `NODE_ENV=production` in the BFF process itself (`npm run start:local`
   passes it through turbo): in any other environment it serves its API docs at `/api`, `/api-json` and `/api-yaml`.
   A host other than `localhost` or `127.0.0.1` needs HTTPS: the BFF's cookies are `Secure`, so sign-in, cart and
   checkout fail without it, and an `http:` value in `SITE_URLS`, or in `FRONTEND_URL` when `SITE_URLS` is unset, stops
   the storefront at start.
   Set `SITE_URLS` to the demo's origin plus its base path (format as in `.env.example`), or canonical URLs, hreflang,
   the sitemap and the Open Graph images lose the base path; an invalid value stops the storefront at start. At an
   address not listed there, the language switch keeps the untranslated path, so a product or category whose slug
   differs per language may end on the not-found page.
   Build and run every instance with the same `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` (see `.env.example`).
   `FRONTEND_URL` stays a bare origin: the BFF uses it as its CORS origin.
4. **Check `/bff/capabilities` after each deploy** (`CapabilitiesResponse` in
   `core/contracts/src/capabilities/capabilities.ts`). Read `leftOut` first: an id listed there means that vendor's
   variables are unset on the deployment, and its category's other integration serves instead. Without a visitor's
   choice it must answer `"demo": true`, `"selection": "shop"` and, per category, the first integration the demo
   config names. `"demo": false` means the build ran on the shop config (step 1 skipped); a wrong integration that
   `leftOut` does not explain means the deployed config is not the one meant. Then pick another integration in the storefront's `/setup` page: the provider switch must offer the
   others.
5. **Let a stopped app finish.** The host sends SIGTERM and has to wait before it kills the app. The storefront needs
   more than 10 seconds: it ends open requests after 10, and `docker stop` waits only 10 by default, so give it a
   longer `--timeout`. The BFF has no limit of its own: wait longer than its slowest request. With commercetools the
   cart recalculation alone can take 62 seconds (the "Slow" row in [failure-modes.md](failure-modes.md)), and starting
   a payment makes more calls before and after it, so set a higher limit than that. SIGTERM has to reach the app
   itself: run the built BFF with `node dist/main.js` in `apps/bff`, not with `npm run start:local`, because turbo
   kills its tasks after 10 seconds however long the host waits.
