# Deploying to Upsun

`config.yaml` here is the Upsun config of a SHOPin project: two apps, `storefront` (Next.js) and `bff` (NestJS),
both built from the repository itself, and the routes in front of them. Hosting is not a setup choice: setup and the
shop config know nothing of it, and nothing here changes the apps.

## Deploy

1. Copy the config to where Upsun reads it, the repository root, and commit it:

   ```sh
   mkdir -p .upsun && cp infra/upsun/config.yaml .upsun/config.yaml
   ```

2. Create the Upsun project and add its git remote (`upsun project:create`, then `upsun project:set-remote`).
   Attach the shop's domain now, before the variables that hold it: a `CNAME` record to the host that
   `upsun environment:info edge_hostname` prints, then `upsun domain:add <your-domain>`. DNS can take up to 72 hours.
3. Set the variables below, on the project or per environment as the table says. Secrets first, each on
   its own, the value typed at the prompt.
4. Push. Each app's build hook runs `bash infra/upsun/build.sh <app>`: `npm ci` (with the devDependencies the build
   needs), `npm run setup` on the committed shop config, then the app's own `build`. The repository's `.npmrc`
   applies (no install scripts, packages at least 7 days old). The apps run with `NODE_ENV=production`; `next build`
   builds for production on its own.
5. The BFF's `post_deploy` hook runs this check against itself once it takes requests; a failure shows in the
   post-deploy log (`upsun log post-deploy --app bff`), but the release stays live (a hook cannot roll back). Check it
   from outside after every deploy too:

   ```sh
   node scripts/checks/bff-capabilities.mjs https://<your-domain>/bff
   ```

   It fails when the BFF does not answer or a category is unavailable (its platform refused the credentials at
   start), and prints what serves each category. A required variable left unset stops the BFF at start, naming it:
   the app log shows it (`upsun log app --app bff`), and the check then fails on the missing answer.

CI runs the same build script for both apps on a fresh checkout, and `npm run test` runs the tests in this folder
(alone: `node --test infra/upsun/*.test.mjs`): the routes, the cache rules, the variable table below and a scan for secret
values in these files.

## What the routes do

- Only HTTPS, TLS 1.2 or newer, with HSTS; plain HTTP redirects to HTTPS. `include_subdomains` and `preload` are left
  to the project.
- `/bff` goes to the BFF, everything else to the storefront. The storefront reaches the BFF through the `bff`
  relationship (`http://bff.internal/bff`), not the public route.
- The edge caches only `/_next/static` (file names carry a content hash). Pages and `/bff` are never cached at the
  edge: the storefront picks the variant from a cookie, and BFF answers are per shopper. Next.js caches the
  data the pages fetch.
- After a deploy no data of the previous release is served: the storefront's deploy hook empties the Next.js cache
  mount before the new release takes requests, and the restart drops the in-memory cache. `pre_start` empties the
  mount on every other start too. This counts on Upsun's default stop-start deployment: in a rolling one the old
  release serves during the deploy, and may write to the mount after the hook.

## Variables

Upsun project variables reach both apps unless `--app-scope` names one. It follows the App column: `--app-scope bff` or
`--app-scope storefront` for a variable one app reads, no flag for `both`; do not create the `none` rows on the host.
`COMMERCETOOLS_STORE_KEYS` stays without a scope: the build of both apps runs setup, which can need it.
Create each with the `env:` prefix so the apps see it under its own name.

A secret is a sensitive runtime variable, hidden from the build. Leave out `--value`: the CLI asks for it, so the
value is in no printed command and no shell history.

```sh
upsun variable:create --level project --app-scope bff --name env:JWT_SIGNING_KEY --sensitive true --visible-build false --visible-runtime true
```

Any other project variable (`--visible-build true` where the table says build):

```sh
upsun variable:create --level project --name env:LOG_LEVEL --value info --visible-build false --visible-runtime true
```

A variable that holds the shop's own address differs per environment. Create it for the production environment, not
inherited, so that a preview never uses production's address; each preview environment needs its own
(`--app-scope storefront --visible-build true` for `NEXT_PUBLIC_BFF_EXTERNAL_URL`, which the storefront's build reads):

```sh
upsun variable:create --level environment --environment <production-environment> --inheritable false --name env:FRONTEND_URL --value https://<your-domain> --visible-build false --visible-runtime true
```

`FRONTEND_URL` and `NEXT_PUBLIC_BFF_EXTERNAL_URL` must hold the URL the environment is really served on: the generated
one until the domain is attached (Upsun then turns production's generated URL off). Changing the second needs a new build.

After changing a variable only the BFF gets, such as `CONTENTFUL_ENVIRONMENT` or `COMMERCETOOLS_PROJECT_KEY`, redeploy
or restart the storefront too: otherwise it can show the old store config for an hour or longer.

`.env.example` says what each one does and its format. "Build" means the build reads it too: `NEXT_PUBLIC_*` values
are built into the storefront, so a change needs a new build.

| Variable                             | App        | When           | Sensitive | Where set                                                                        |
| ------------------------------------ | ---------- | -------------- | --------- | -------------------------------------------------------------------------------- |
| `NODE_ENV`                           | both       | build, runtime | no        | `config.yaml` (`production`)                                                     |
| `NEXT_BFF_INTERNAL_URL`              | storefront | runtime        | no        | `config.yaml` (the relationship)                                                 |
| `NEXT_PUBLIC_BFF_EXTERNAL_URL`       | storefront | build, runtime | no        | per environment (`https://<your-domain>/bff`)                                    |
| `FRONTEND_URL`                       | both       | runtime        | no        | per environment (`https://<your-domain>`)                                        |
| `SITE_URLS`                          | storefront | runtime        | no        | per environment, optional: unset, or the one domain this config serves           |
| `NEXT_PUBLIC_IMAGE_CDN_URL`          | storefront | build, runtime | no        | project variable, optional                                                       |
| `NEXT_PUBLIC_IMAGE_CDN_HOSTS`        | storefront | build, runtime | no        | project variable, optional                                                       |
| `NEXT_DRAFT_MODE_HTTPS`              | storefront | runtime        | no        | leave unset (HTTPS)                                                              |
| `NEXT_DRAFT_MODE_SECRET`             | both       | runtime        | yes       | project variable                                                                 |
| `BFF_INTERNAL_SECRET`                | both       | runtime        | yes       | project variable                                                                 |
| `STOREFRONT_REVALIDATE_SECRET`       | both       | runtime        | yes       | project variable, optional, see below                                            |
| `LOG_LEVEL`                          | both       | runtime        | no        | project variable, optional                                                       |
| `LOG_PRETTY_PRINT`                   | both       | runtime        | no        | project variable (`false`)                                                       |
| `BFF_ERROR_DETAILS`                  | bff        | runtime        | no        | leave unset                                                                      |
| `OTEL_EXPORTER_OTLP_ENDPOINT`        | both       | runtime        | no        | project variable, optional                                                       |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | both       | runtime        | no        | project variable, optional                                                       |
| `OTEL_EXPORTER_OTLP_HEADERS`         | both       | runtime        | yes       | project variable, optional (a hosted collector's API key)                        |
| `OTEL_SERVICE_NAME`                  | both       | runtime        | no        | leave unset: each app then reports its own name                                  |
| `BFF_RATE_LIMIT_ENABLED`             | bff        | runtime        | no        | leave unset (off): no limit on sign-in or payment, see below                     |
| `BFF_RATE_LIMIT_TTL`                 | bff        | runtime        | no        | leave unset: no effect while the limit is off                                    |
| `BFF_RATE_LIMIT_LIMIT`               | bff        | runtime        | no        | leave unset: no effect while the limit is off                                    |
| `BFF_RATE_LIMIT_SECURE_TTL`          | bff        | runtime        | no        | leave unset: no effect while the limit is off                                    |
| `BFF_RATE_LIMIT_SECURE_LIMIT`        | bff        | runtime        | no        | leave unset: no effect while the limit is off                                    |
| `BFF_TRUSTED_PROXIES`                | bff        | runtime        | no        | leave unset until measured, see below                                            |
| `MAINTENANCE_MODE`                   | both       | runtime        | no        | project variable, optional                                                       |
| `MAINTENANCE_RETRY_AFTER`            | storefront | runtime        | no        | project variable, optional                                                       |
| `MAINTENANCE_BYPASS_SECRET`          | storefront | runtime        | yes       | project variable, optional                                                       |
| `JWT_ENCRYPTION_KEY`                 | bff        | runtime        | yes       | project variable                                                                 |
| `JWT_SIGNING_KEY`                    | bff        | runtime        | yes       | project variable                                                                 |
| `CSRF_TOKEN_ENCRYPTION_KEY`          | bff        | runtime        | yes       | project variable                                                                 |
| `CSRF_TOKEN_SIGNING_KEY`             | bff        | runtime        | yes       | project variable                                                                 |
| `COMMERCETOOLS_PROJECT_KEY`          | bff        | runtime        | no        | project variable, with commercetools                                             |
| `COMMERCETOOLS_CLIENT_ID`            | bff        | runtime        | no        | project variable, with commercetools                                             |
| `COMMERCETOOLS_CLIENT_SECRET`        | bff        | runtime        | yes       | project variable, with commercetools                                             |
| `COMMERCETOOLS_API_URL`              | bff        | runtime        | no        | project variable, with commercetools                                             |
| `COMMERCETOOLS_AUTH_URL`             | bff        | runtime        | no        | project variable, with commercetools                                             |
| `COMMERCETOOLS_STORE_KEYS`           | both       | build, runtime | no        | project variable, with commercetools; `storeKeys` in the shop config replaces it |
| `COMMERCETOOLS_ADMIN_CLIENT_ID`      | none       | runtime        | no        | not on the host (bootstrap only)                                                 |
| `COMMERCETOOLS_ADMIN_CLIENT_SECRET`  | none       | runtime        | yes       | not on the host (bootstrap only)                                                 |
| `CONTENTFUL_SPACE`                   | bff        | runtime        | no        | project variable, with Contentful                                                |
| `CONTENTFUL_ENVIRONMENT`             | bff        | runtime        | no        | project variable, with Contentful                                                |
| `CONTENTFUL_ACCESS_TOKEN`            | bff        | runtime        | yes       | project variable, with Contentful                                                |
| `CONTENTFUL_PREVIEW_ACCESS_TOKEN`    | bff        | runtime        | yes       | project variable, with Contentful preview                                        |
| `CONTENTFUL_MANAGEMENT_ACCESS_TOKEN` | none       | runtime        | yes       | not on the host (demo content only)                                              |
| `ALGOLIA_APP_ID`                     | bff        | runtime        | no        | project variable, with Algolia                                                   |
| `ALGOLIA_SEARCH_API_KEY`             | bff        | runtime        | yes       | project variable, with Algolia                                                   |
| `ALGOLIA_INDEX_NAME`                 | bff        | runtime        | no        | project variable, with Algolia                                                   |
| `ALGOLIA_WRITE_API_KEY`              | none       | runtime        | yes       | not on the host (indexing only)                                                  |
| `MOCK_CMS_PREVIEW_ORIGINS`           | storefront | runtime        | no        | leave unset (mock CMS only)                                                      |
| `MOCK_AUTH_TEST_INBOX`               | bff        | runtime        | no        | leave unset (test stacks only)                                                   |
| `MOCK_COMMERCE_TEST_HOOKS`           | bff        | runtime        | no        | leave unset (test stacks only)                                                   |

Leave `BFF_RATE_LIMIT_ENABLED` unset until `BFF_TRUSTED_PROXIES` names the addresses Upsun's router connects from:
without them the BFF counts requests by connection address, so all shoppers would share one limit. Upsun documents that
its router appends the shopper's address to `X-Forwarded-For`, but not the address the app sees the connection from.
Measure it once, on a throwaway environment with this as the `bff` app's start command:

```sh
node -e 'require("http").createServer((q,s)=>s.end(JSON.stringify([q.socket.remoteAddress,q.headers["x-forwarded-for"]]))).listen(process.env.PORT)'
```

Call it from outside with `curl -H 'X-Forwarded-For: 192.0.2.1' https://<environment-domain>/bff`. The first value, or its
range if it changes between deploys, goes into `BFF_TRUSTED_PROXIES`, and so does every address that follows your own
in the second. No wider: whoever connects from a listed address can claim any other and get around the limits.

With the limit off, the BFF does not limit sign-in, registration, discount codes or payment. Until it is on, a live shop
needs a CDN or WAF in front with a limit per client address, at least on sign-in, registration, password
reset, discount codes and starting a payment (`POST /bff/payment/initiate`), and the shop must not be reachable
around it. Keep the payment provider's notification (`/bff/payment/notify`) out of a tight limit: its calls come from
few addresses.

With `STOREFRONT_REVALIDATE_SECRET` set, run one storefront instance or give the storefront a shared `cacheHandler`:
otherwise the other instances can show the stock from before an order. Once a page's entry is 60 seconds old, the next
visit may still show it but refreshes it, and the visit after that is right. The cache mount they share does not change
that: each keeps the expired pages' list in its own memory. An environment with the secret also needs its own
`FRONTEND_URL`: without it the BFF expires no page, and product pages show the stock from before an order in the same
way. With the secret unset, product pages are not cached.

"With commercetools" and the like: set it when the shop config uses that integration (`config/shop/shopin.config.ts`);
the integration's README names what each one needs.
