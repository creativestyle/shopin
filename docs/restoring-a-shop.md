# Restoring a shop

The apps keep no data of their own: a shop's state lives in the platforms behind them, in its hosting and in its
secrets. This page is for a shop on commercetools and Contentful. It says how each part is backed up and brought back,
and what cannot be.

> **Last drill:** not run yet. After the [drill](#the-drill), write its date and result here.

## Where the state lives

Fill in the last column before you need it: how much work you can afford to lose (recovery point) and how long the
part may be missing (recovery time). A target the backup source cannot reach needs another source.

| Part                        | Backup source                                                                    | Recovery point it allows                                     | Recovery time depends on                         | Your target (point / time) |
| --------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------ | -------------------------- |
| commercetools data          | commercetools' own backups, [through support](#commercetools-data)               | The last 48 hours: every 2 hours; before that: one per day   | commercetools support; ask for their estimate    |                            |
| commercetools configuration | The same backups; for an empty project the [setup command](#an-empty-project)    | The backup; or SHOPin's standard setup, without your changes | One command, then what it leaves out             |                            |
| Contentful space            | Your [scheduled export](#contentful)                                             | The last export: the schedule you choose                     | The size of the space, its asset files above all |                            |
| Hosting configuration       | Git: `.upsun/config.yaml`, copied from [`infra/upsun`](../infra/upsun/README.md) | The last commit; values set on the host: your copy of them   | A new project, its variables, a deploy, DNS      |                            |
| Secrets                     | Your secret store: keep every value there, not only on the host                  | The last change you stored                                   | Setting them, or [replacing them](#secrets)      |                            |

Not state, because it is built again: the Next.js cache, and the product records in Algolia, which
`npm run sync -w @integrations/algolia-search` writes from commercetools. Synonyms set in the Algolia dashboard are not
in commercetools: keep a copy.

After a full loss, restore in this order: commercetools, Contentful, secrets and hosting, then the Algolia sync. Then
check the shop with `node scripts/checks/bff-capabilities.mjs https://<your-domain>/bff`.

## commercetools data

Products, prices, stock, customers, carts and orders come back only from commercetools' backups.
commercetools [keeps them for up to 14 days](https://docs.commercetools.com/offering/backups) and restores on request,
with "commercially reasonable efforts"; fees may apply. A project deleted within that time can be restored too: the same
request covers "data from Projects deleted within the backup retention period".

1. Ask at once: each day the oldest backup is deleted.
2. File the request at <https://support.commercetools.com>, as
   [a registered user who is signed in](https://docs.commercetools.com/offering/support). Make sure two people in the
   team have such an account.
3. We suggest naming the project key, its region, what was lost, and the last time (with time zone) the data was right.
   Ask how long it takes, what it costs, and what happens to orders placed since: the vendor's page says none of this.
4. To stop new orders meanwhile, set `MAINTENANCE_MODE=true` and restart both apps (`.env.example`). A payment started
   before the switch still ends as an order: note the orders that arrive after it and name them in the request.
5. Afterwards run the Algolia sync, if the shop uses Algolia.

### An empty project

When there is no backup to restore, the setup command recreates the configuration SHOPin needs in an empty project:

1. In the new project's Merchant Center (Settings > Project settings), add the languages, countries and currencies of the
   stores. The run stops when one is missing.
2. In the root `.env`, set the new `COMMERCETOOLS_PROJECT_KEY`, `COMMERCETOOLS_API_URL` and `COMMERCETOOLS_AUTH_URL`, and
   empty `COMMERCETOOLS_CLIENT_ID` and `COMMERCETOOLS_CLIENT_SECRET`. With the old client still there, the run creates no
   client for the new project, and still ends without an error.
3. Run the command with an admin API client. It writes the shop's new client to `.env`:

   ```sh
   npm run bootstrap -w @integrations/commercetools-bootstrap
   ```

4. Set the same five variables on the host, and restart both apps.

Run it before loading any catalog: it refuses a project that holds categories, products or anything else it did not
create. It knows only the stores `us-store` and `eu-store`: when the shop config names another, it stops before it writes
anything. Name those two in `storeKeys` (or in `COMMERCETOOLS_STORE_KEYS`, for a language `storeKeys` leaves out) for the
run, then create your own stores and change the keys back. Details: its
[README](../integrations/commercetools/bootstrap/README.md).

It does **not** bring back:

- orders, customers and carts: without a backup from commercetools they are lost;
- categories, products, prices and stock: load them again from the system they come from;
- anything you added or changed in the project yourself, such as discounts or your own types.

## Contentful

Contentful does not restore a deleted entry, and recovers a deleted space or environment only on request, for up to 25
days ([its FAQ](https://www.contentful.com/help/faq/backup-security-and-hosting/)). Your backup is your own export.

The commands use [Contentful's CLI](https://www.contentful.com/developers/docs/tutorials/cli/import-and-export/), which
npx downloads, in one exact version: raise it only on purpose, since it runs with your token.
`npx contentful-export` did not start when we tried it (8.5.2, Node 24). `npm run snapshot` and `npm run demo-data` are
no backup: they save and load SHOPin's demo content.

A command gets its token from a config file outside the repository, readable by you only (`chmod 600`), never on the
command line:

```json
{ "spaceId": "<space>", "managementToken": "<token>" }
```

A personal access token has all rights of its owner, so use two:

- `contentful-backup.json`, for the scheduled export: the token of a user limited to this space who may only read it. An
  export from `master` also reads webhooks and roles and fails when the user may not. Allow it, or add
  `--skip-webhooks --skip-roles`, which leaves them out of the backup.
- `contentful-import.json`, for an import: a token that may write. Delete the file and revoke the token afterwards.

### Scheduled export

Save this as a script outside the repository. `<environment>` is the value of the shop's `CONTENTFUL_ENVIRONMENT`:

```sh
#!/bin/sh
set -e
umask 077
DIR="$HOME/contentful-backups/$(date +%F)"
mkdir -p "$DIR"
npx --yes contentful-cli@4.0.20 space export --config "$HOME/contentful-backup.json" --environment-id <environment> \
  --include-drafts --download-assets --export-dir "$DIR" --content-file space.json --error-log-file /dev/null \
  > "$DIR/export.log" 2>&1
# A failed asset download does not fail the export: only its result table shows it
grep -q 'Errors  *│ 0 ' "$DIR/export.log"
```

Run it on a schedule, here every night at 2:00 with cron (`npx` must be on cron's `PATH`). The interval is your
recovery point:

```text
0 2 * * * sh $HOME/contentful-export.sh
```

Alert when the script exits with an error; `export.log` says why. Keep several exports, and copy them to protected storage
off the machine: they hold unpublished content. The separate error log is off because it can contain request headers;
`export.log` shows only the last five characters of the token.

The export leaves out archived entries and assets (`--include-archived` adds them), webhook credentials, version history,
apps and UI extensions. The import leaves out roles and space members. Webhooks and roles are exported only from an
environment named `master`, and webhooks imported only into one; elsewhere both are skipped without an error, so keep your
own copy of those settings. Do not rely on an export for scheduled releases: Contentful's own pages disagree on them.

### Import

The target needs the same default locale as the source. Use the folder of the export as `DIR`:

```sh
npx --yes contentful-cli@4.0.20 space import --config "$HOME/contentful-import.json" --environment-id <target-environment> \
  --content-file "$DIR/space.json" --upload-assets --assets-directory "$DIR" --error-log-file /dev/null
```

`<target-environment>` is where the content goes. In the drill it is the new environment, never the one in
`CONTENTFUL_ENVIRONMENT`.

> **Pending edits go live.** An entry that was published and had unpublished edits is
> [published with those edits](https://github.com/contentful/contentful-import#readme).

An import creates what is missing and overwrites what has the same ID, later edits included. It deletes nothing. For a
new space, put its ID in the config file, then set `CONTENTFUL_SPACE`, `CONTENTFUL_ENVIRONMENT` and new access tokens for
the shop, and add the webhook credentials and the preview URL again.

### The drill

Do it once now, and again after a change to the content model. A new environment is
[a copy of an existing one](https://www.contentful.com/developers/docs/concepts/multiple-environments/), so importing
into it proves nothing by itself: export, create an environment, delete one page entry and change another there, import
into it, check that both are back, then delete the environment.

## Secrets

The [variable table](../infra/upsun/README.md#variables) says which variables are secret and where each is set. A lost
one is replaced, not restored:

- `JWT_ENCRYPTION_KEY`: every shopper's session ends: customers sign in again, and guests lose their cart.
- `JWT_SIGNING_KEY`: a shopper who is paying during the change never sees the order on the return page: it stays
  pending, then says the payment is unconfirmed. The provider's notification still creates the order. The hashes in the
  sign-in log change.
- `CSRF_TOKEN_ENCRYPTION_KEY`, `CSRF_TOKEN_SIGNING_KEY`: an open page fetches a new token when its old one is
  refused, so shoppers notice nothing.
- `BFF_INTERNAL_SECRET`, `STOREFRONT_REVALIDATE_SECRET`, `NEXT_DRAFT_MODE_SECRET`: set the same value for both apps.
  The last one is also part of the preview URL in Contentful.
- `COMMERCETOOLS_CLIENT_SECRET` (with a new `COMMERCETOOLS_CLIENT_ID`), `CONTENTFUL_ACCESS_TOKEN`,
  `CONTENTFUL_PREVIEW_ACCESS_TOKEN`, `ALGOLIA_SEARCH_API_KEY`: create a new one on the platform, set it on the host, restart
  both apps, then delete the old one.
