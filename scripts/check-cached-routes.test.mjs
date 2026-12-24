import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CACHED_ROUTES, findUncachedRoutes } from "./check-cached-routes.mjs";

function build(dynamicRoutes) {
  const dir = mkdtempSync(join(tmpdir(), "cached-routes-"));
  writeFileSync(
    join(dir, "prerender-manifest.json"),
    JSON.stringify({ routes: {}, dynamicRoutes }),
  );
  return dir;
}

test("passes a build that generates the home and content pages on first request", () => {
  const dir = build(
    Object.fromEntries(CACHED_ROUTES.map((r) => [r, { fallback: null }])),
  );
  try {
    assert.deepEqual(findUncachedRoutes(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("names a route rendered per request, and one that 404s paths not built", () => {
  const dir = build({ "/[variant]/[locale]/[...page]": { fallback: false } });
  try {
    assert.deepEqual(findUncachedRoutes(dir), [
      ["/[variant]/[locale]", "rendered per request (dynamic)"],
      [
        "/[variant]/[locale]/[...page]",
        "not generated on its first request (fallback)",
      ],
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails when there is no build to check: a skipped build step is not a cached build", () => {
  const empty = mkdtempSync(join(tmpdir(), "cached-routes-"));
  try {
    assert.throws(
      () => findUncachedRoutes(empty),
      /No storefront build in .*\. Fix: build the storefront/,
    );
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
