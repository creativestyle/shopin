// What the Upsun config promises: HTTPS only with TLS 1.2 or newer, edge caching only for content-hashed files,
// no cached data across a deploy, and a build from the project itself. Run: node --test infra/upsun/*.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const here = import.meta.dirname;
const { applications, routes } = parse(
  readFileSync(join(here, "config.yaml"), "utf8"),
);
const buildScript = readFileSync(join(here, "build.sh"), "utf8");
const https = Object.entries(routes).filter(([url]) =>
  url.startsWith("https://"),
);

test("serves over HTTPS only, with TLS 1.2 or newer", () => {
  assert.equal(routes["https://{default}/"]?.upstream, "storefront:http");
  assert.equal(routes["http://{default}/"]?.type, "redirect");
  assert.equal(routes["http://{default}/"].to, "https://{default}/");
  for (const [url, route] of https) {
    assert.match(route.tls?.min_version ?? "", /^TLSv1\.[23]$/, url);
  }
  for (const [url, route] of Object.entries(routes).filter(
    ([url]) => !url.startsWith("https://"),
  )) {
    assert.equal(route.type, "redirect", url);
    assert.match(route.to, /^https:\/\//, url);
  }
});

test("the edge caches only content-hashed static files", () => {
  for (const [url, route] of https) {
    assert.equal(
      typeof route.cache?.enabled,
      "boolean",
      `${url} states whether the edge may cache it`,
    );
    const path = new URL(url.replace("{default}", "example.com")).pathname;
    assert.equal(route.cache.enabled, path === "/_next/static", url);
  }
  assert.ok(
    https.some(([url]) => url.endsWith("/bff")),
    "the BFF route exists",
  );
});

test("a deploy empties the Next.js cache mount before serving", () => {
  const { mounts, hooks } = applications.storefront;
  const paths = Object.keys(mounts);
  assert.deepEqual(paths, [
    "apps/presentation/.next/standalone/apps/presentation/.next/cache",
  ]);
  assert.equal(hooks.deploy, `find ${paths[0]} -mindepth 1 -delete`);
});

test("each app builds from the project with the build script, in production", () => {
  assert.deepEqual(Object.keys(applications).sort(), ["bff", "storefront"]);
  for (const [name, app] of Object.entries(applications)) {
    assert.equal(app.hooks.build, `bash infra/upsun/build.sh ${name}`, name);
    assert.equal(app.build.flavor, "none", name);
    assert.equal(app.variables.env.NODE_ENV, "production", name);
    assert.equal(app.source.root, "/", name);
  }
  // The BFF checks itself after each deploy, with the same check the README runs from outside
  const check =
    'node scripts/checks/bff-capabilities.mjs "http://localhost:$PORT/bff"';
  assert.equal(applications.bff.hooks.post_deploy, check);
  assert.match(buildScript, /^npm run setup\b.* --include=dev\b/m);
  // Nothing is copied over the apps' sources: only build output into the standalone server
  for (const [, target] of buildScript.matchAll(
    /^[ \t]*(?:cp|mv|rsync|ln)\b.*[ \t](\S+)$/gm,
  )) {
    assert.match(target, /^"\$standalone\//, target);
  }
  assert.doesNotMatch(buildScript, /npm run use|pkg set|sed -i|patch /);
});
