#!/usr/bin/env bash
# The build hook of each app in infra/upsun/config.yaml, and what CI runs on a fresh checkout.
# Usage: bash infra/upsun/build.sh storefront|bff   (from the repository root)
set -euo pipefail

case "${1:-}" in
  storefront) package=@apps/presentation ;;
  bff) package=@apps/bff ;;
  *) echo "usage: bash infra/upsun/build.sh storefront|bff" >&2; exit 1 ;;
esac

cache="${PLATFORM_CACHE_DIR:-${TMPDIR:-/tmp}/upsun-cache}"
# NODE_ENV=production would leave out the devDependencies the build needs (turbo, typescript, the Nest CLI)
npm ci --include=dev --cache "$cache/npm"
# The committed shop config, as CI checks it: installs its integrations and writes the BFF's wiring.
# Setup runs its own npm install, which without the flag (npm passes it on) removes the devDependencies again
npm run setup --include=dev --cache "$cache/npm"
npx turbo run build --filter="$package" --cache-dir="$cache/turbo"

if [ "$1" = storefront ]; then
  # The standalone server serves these two from its own folder (as the app's build:e2e script does)
  standalone=apps/presentation/.next/standalone/apps/presentation
  cp -r apps/presentation/public "$standalone/"
  cp -r apps/presentation/.next/static "$standalone/.next/"
fi
