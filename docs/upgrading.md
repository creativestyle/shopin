# Upgrading

A shop is a copy of this repository with its own config, integrations and features. Upgrading is taking the newer
SHOPin's commits into that copy.

1. **Read the release notes** of every version between yours and the target. Changes to an
   [extension point](extension-points.md) are listed under _Extension points_ with the steps to move over; apply
   them to your own integrations and features.
2. **Merge** the release into your branch. Conflicts in the files setup writes (`*.generated.ts`, `SETUP-NOTES.md`, the
   workspaces in the root `package.json`, the apps' `@integrations/*` dependencies, `package-lock.json`) are resolved by
   taking either side and running setup, which rewrites them; your shop config (`config/shop/shopin.config.ts`) is yours.
3. **Reinstall and rewire**:

   ```bash
   npm install          # not npm ci: the merged lockfile may not match package.json until setup rewrote both
   npm run setup
   npm run config:check
   npm ci               # the lockfile setup wrote installs as it is
   ```

4. **Check** what CI checks: `npm run check-types`, `npm run lint` (the boundary lint included), `npm run test`, and
   the contract suite in each integration you wrote (see [Adding a commerce platform](adding-a-commerce-platform.md)).

Node and npm versions come from `engines` in the root `package.json` (Node ≥ 24, npm ≥ 11.11 today); a release that
raises them says so in its notes.
