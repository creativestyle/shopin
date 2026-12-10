# Replacing commercetools

commercetools serves `commerce` (and, with it, its own sign-in in `auth`) in `integrations/commercetools/`. Moving to
another platform is a config change; removing commercetools from the code is a folder deletion.

## 1. Switch

Name the new integrations in `config/shop/shopin.config.ts`. Pairs that need each other change in one call, because
commercetools' own sign-in requires commercetools commerce:

```bash
npm run use commerce mock auth mock      # or your platform's packages, once they exist
```

`use` checks the config before it writes it and refuses a pairing that cannot work, naming the fix. It then runs
`npm run setup`, which installs only the configured integrations. The values you typed in `.env` for commercetools
stay, so switching back needs no new credentials.

A platform SHOPin has no package for needs one first: [Adding a commerce platform](adding-a-commerce-platform.md).
If it has no sign-in of its own, see [Swapping the sign-in](swapping-sign-in.md).

## 2. Remove (optional)

```bash
rm -rf integrations/commercetools        # or one part, e.g. integrations/commercetools/auth
npm run setup
npm run config:check
```

Setup then leaves nothing of it: no workspace, dependency, generated import, root script that runs it, or
`.env.example` block (the one whose title names `integrations/commercetools`). It never writes `.env`: delete the
removed platform's credentials there yourself. If a configured package still depends on a deleted one, setup names it
and changes nothing. `npm run config:check` fails while the lockfile still installs a removed package, or
`.env.example` still holds its block; `npm ci` after setup passes. Algolia search requires commercetools commerce:
switch search away (or leave the line out) before removing commercetools.

CI does the same on every push to `main`: each commercetools part, then the whole vendor, removed in turn, each
followed by setup, `npm ci`, `config:check`, the type check and the unit tests, and on the mock config `npm ls`
listing no commercetools package.
