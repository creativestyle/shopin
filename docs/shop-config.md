# The shop config

`config/shop/shopin.config.ts` chooses the shop's integrations and holds its shop-wide settings. `npm run setup`
checks it and writes what the apps read; a change takes effect after setup and a new build.

A check in `npm run test:scripts` compares the keys, options and defaults below with the code. Default `required`: the
key has none and must be given. `none`: left out, the shop goes without it.

## Keys

| Key                     | Default  | What it does                                                                                                                          |
| ----------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `demo`                  | required | `true`: a category may list several integrations and a visitor chooses between them. Switch it with `npm run use demo` and `demo off` |
| `allowDemoInProduction` | `false`  | Demo stores only: the BFF starts with `NODE_ENV=production` on the demo or a mock integration ([below](#production))                  |
| `categories`            | `[]`     | The shop's own categories, e.g. `['reviews']`, each with a line of its own                                                            |
| `returns`               | none     | Self-service returns; left out, they are off                                                                                          |
| `returns.enabled`       | required | On or off                                                                                                                             |
| `returns.windowDays`    | required | Days after a delivery, 1 to 365                                                                                                       |
| `returns.cost`          | required | Per currency in minor units, 0 = free; one for the currency of every language in `config/locales.json`                                |
| `commerce`              | required | Catalog, cart, checkout, customers and orders                                                                                         |
| `search`                | none     | Product search; left out, the commerce integration's own                                                                              |
| `cms`                   | none     | Pages, header and footer                                                                                                              |
| `psp`                   | none     | Payment                                                                                                                               |
| `auth`                  | none     | Sign-in; left out, the shop serves guests only                                                                                        |

A category names an integration (`commerce: 'mock'`), or one with options:
`commerce: { use: 'commercetools', options: { shippingMode: 'Single' } }`.

## Options

An integration that is not listed has no options. The variable gives the option when the config does not.

| Integration              | Option            | Default            | Variable                   | What it does                                                                                                                    |
| ------------------------ | ----------------- | ------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `commercetools/commerce` | `storeKeys`       | required           | `COMMERCETOOLS_STORE_KEYS` | The commercetools Store per language, e.g. `{ 'en-US': 'us-store' }`; every language needs one                                  |
| `commercetools/commerce` | `shippingMode`    | `"Multiple"`       | none                       | New carts ship to several addresses, or with `Single` to one                                                                    |
| `commercetools/commerce` | `inventoryMode`   | `"ReserveOnOrder"` | none                       | Stock is checked and deducted with the order; `TrackOnly` deducts without a check, `None` leaves it alone                       |
| `commercetools/commerce` | `bestSellingDays` | none               | none                       | Offers best-selling on category listings, by the units sold in that many days (1 to 365); see the commercetools commerce README |

## Secrets

The config is committed, so it holds no secret. An integration marks its secret variables (`secrets` in its
descriptor); setup and the BFF refuse a config with a key named like one, written in any case: `clientSecret` or
`COMMERCETOOLS_CLIENT_SECRET`. Set the variable in `.env` or the environment instead, and replace a secret that was
committed. The check reads names, not values: a secret given as the value of another key is not found.

## Production

With `NODE_ENV=production` the BFF does not start while the demo is on or a configured integration is a mock (`mock: true`
in its descriptor): the mock approves payments without money. Choose real integrations, or leave a category out with
`npm run use <category> none`. A demo store sets `allowDemoInProduction: true` and runs `npm run setup`.

Setup and `config:check` do not refuse such a config, and a deployment that does not set `NODE_ENV=production` for the
BFF is not protected.
