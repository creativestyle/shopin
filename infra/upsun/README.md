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
3. Set the variables below on the project. Secrets first, each on its own, the value typed at the prompt.
4. Push. Each app's build hook runs `bash infra/upsun/build.sh <app>`: `npm ci` (with the devDependencies the build
   needs), `npm run setup` on the committed shop config, then the app's own `build`. The repository's `.npmrc`
   applies (no install scripts, packages at least 7 days old). The apps run with `NODE_ENV=production`; `next build`
   builds for production on its own.
5. The BFF's `post_deploy` hook runs this check against itself once it takes requests; a failure shows in the
   deploy log, but the release stays live (a hook cannot roll back). Check it from outside after every deploy too:

   ```sh
   node scripts/checks/bff-capabilities.mjs https://<your-domain>/bff
   ```

   It fails when the BFF does not answer or a category is unavailable (its platform refused the credentials at
   start), and prints what serves each category. A required variable left unset stops the BFF at start, naming it:
   the deploy log shows it, and the check then fails on the missing answer.

CI runs the same build script for both apps on a fresh checkout, and `npm run test` runs the tests in this folder
(alone: `node --test infra/upsun/*.test.mjs`): the routes, the cache rules, the variable table below and a scan for secret
values in these files.

## What the routes do

- Only HTTPS, TLS 1.2 or newer; plain HTTP redirects to HTTPS.
- `/bff` goes to the BFF, everything else to the storefront. The storefront reaches the BFF through the `bff`
  relationship (`http://bff.internal/bff`), not the public route.
- The edge caches only `/_next/static` (file names carry a content hash). Pages and `/bff` are never cached at the
  edge: the storefront picks the variant from a cookie, and BFF answers are per shopper. Next.js caches the
  data the pages fetch.
- After a deploy no data of the previous release is served: the storefront's deploy hook empties the Next.js cache
  mount before the new release takes requests, and the restart drops the in-memory cache.

## Variables

Upsun project variables reach both apps. Create each with the `env:` prefix so the apps see it under its own name.

A secret is a sensitive runtime variable, hidden from the build. Leave out `--value`: the CLI asks for it, so the
value is in no printed command and no shell history.

```sh
upsun variable:create --level project --name env:JWT_SIGNING_KEY --sensitive true --visible-build false --visible-runtime true
```

Any other variable:

```sh
upsun variable:create --level project --name env:FRONTEND_URL --value https://<your-domain> --visible-build true --visible-runtime true
```

`.env.example` says what each one does and its format. "Build" means the build reads it too: `NEXT_PUBLIC_*` values
are built into the storefront, so a change needs a new build.

| Variable                             | App        | When           | Sensitive | Where set                                                                        |
| ------------------------------------ | ---------- | -------------- | --------- | -------------------------------------------------------------------------------- |
| `NODE_ENV`                           | both       | build, runtime | no        | `config.yaml` (`production`)                                                     |
| `NEXT_BFF_INTERNAL_URL`              | storefront | runtime        | no        | `config.yaml` (the relationship)                                                 |
| `NEXT_PUBLIC_BFF_EXTERNAL_URL`       | storefront | build, runtime | no        | project variable (`https://<your-domain>/bff`)                                   |
| `FRONTEND_URL`                       | both       | runtime        | no        | project variable (`https://<your-domain>`)                                       |
| `SITE_URLS`                          | storefront | runtime        | no        | project variable, optional                                                       |
| `NEXT_PUBLIC_IMAGE_CDN_URL`          | storefront | build, runtime | no        | project variable, optional                                                       |
| `NEXT_PUBLIC_IMAGE_CDN_HOSTS`        | storefront | build, runtime | no        | project variable, optional                                                       |
| `NEXT_DRAFT_MODE_HTTPS`              | storefront | runtime        | no        | leave unset (HTTPS)                                                              |
| `NEXT_DRAFT_MODE_SECRET`             | both       | runtime        | yes       | project variable                                                                 |
| `BFF_INTERNAL_SECRET`                | both       | runtime        | yes       | project variable                                                                 |
| `LOG_LEVEL`                          | both       | runtime        | no        | project variable, optional                                                       |
| `LOG_PRETTY_PRINT`                   | both       | runtime        | no        | project variable (`false`)                                                       |
| `BFF_ERROR_DETAILS`                  | bff        | runtime        | no        | leave unset                                                                      |
| `OTEL_EXPORTER_OTLP_ENDPOINT`        | both       | runtime        | no        | project variable, optional                                                       |
| `BFF_RATE_LIMIT_ENABLED`             | bff        | runtime        | no        | project variable                                                                 |
| `BFF_RATE_LIMIT_TTL`                 | bff        | runtime        | no        | project variable                                                                 |
| `BFF_RATE_LIMIT_LIMIT`               | bff        | runtime        | no        | project variable                                                                 |
| `BFF_RATE_LIMIT_SECURE_TTL`          | bff        | runtime        | no        | project variable                                                                 |
| `BFF_RATE_LIMIT_SECURE_LIMIT`        | bff        | runtime        | no        | project variable                                                                 |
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

"With commercetools" and the like: set it when the shop config uses that integration (`config/shop/shopin.config.ts`);
the integration's README names what each one needs.
