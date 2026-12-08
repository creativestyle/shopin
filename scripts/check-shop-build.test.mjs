import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findDemoCode } from "./check-shop-build.mjs";

function build(files) {
  const dir = mkdtempSync(join(tmpdir(), "shop-build-"));
  writeFileSync(join(dir, "BUILD_ID"), "build");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

test("finds demo code in a build, and passes a build without it", () => {
  const demo = build({
    "static/chunks/a.js": 'title:"Demo Store Notice"',
    "server/app/page.js": 'require("@demo/mock-tracking-tags")',
    "cache/old.js": "@demo/ (the build cache is not the build)",
  });
  const shop = build({
    "server/app/page.js": "demo-disclaimer-modal-wrapper.tsx: return null",
  });
  // a demo package traced into the standalone output, as a link
  mkdirSync(join(demo, "standalone/node_modules/@demo"), { recursive: true });
  symlinkSync(
    join(demo, "static"),
    join(demo, "standalone/node_modules/@demo/demo-disclaimer"),
  );
  try {
    assert.deepEqual(findDemoCode(demo).sort(), [
      ["server/app/page.js", "@demo/"],
      ["standalone/node_modules/@demo/demo-disclaimer", "@demo/"],
      ["static/chunks/a.js", "Demo Store Notice"],
    ]);
    assert.deepEqual(findDemoCode(shop), []);
  } finally {
    rmSync(demo, { recursive: true, force: true });
    rmSync(shop, { recursive: true, force: true });
  }
});

test("fails when there is no build to scan: a skipped build step is not a clean build", () => {
  const empty = mkdtempSync(join(tmpdir(), "shop-build-"));
  try {
    for (const dir of [empty, join(empty, "missing")]) {
      assert.throws(
        () => findDemoCode(dir),
        /No storefront build in .*\. Fix: build the storefront/,
      );
    }
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
